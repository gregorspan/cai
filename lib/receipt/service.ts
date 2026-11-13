import { desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { lineItems, receipts, variants, projects } from '@/lib/db/schema';
import { optionalEnv } from '@/lib/env';
import { getEntitlements } from '@/lib/entitlements';
import { computeForVariant, ifcIdsByLine } from '@/lib/variants/calc';
import { findEpd } from '@/lib/epd/store';
import { getProduct, quarryStatus } from '@/lib/quarry/client';
import { normalizeQuarryProduct } from '@/lib/quarry/normalize';
import { signPayload } from './canonical';
import { buildReceiptPayload, type ReceiptEnvelope } from './receipt';
import type { EpdLookup, EpdReference } from './verify';

export async function createReceipt(variantId: number, teamId: number) {
  const ent = await getEntitlements(teamId);
  const [row] = await db
    .select({ variant: variants, project: projects })
    .from(variants)
    .innerJoin(projects, eq(projects.id, variants.projectId))
    .where(eq(variants.id, variantId));
  const { result } = await computeForVariant(variantId, { allStages: ent.allStages });
  const guids = await ifcIdsByLine(variantId);
  const codes = new Map(
    (await db.select({ id: lineItems.id, code: lineItems.code }).from(lineItems).where(eq(lineItems.variantId, variantId))).map((l) => [l.id, l.code])
  );
  const signed = ent.signedReceipts;
  const secret = signed ? optionalEnv('RECEIPT_HMAC_SECRET') : null;
  if (signed && !secret) throw new Error('RECEIPT_HMAC_SECRET is not set; cannot sign receipts.');
  const payload = buildReceiptPayload(result, {
    generatedAt: new Date().toISOString(),
    signed,
    stageScope: ent.allStages ? 'all' : 'A1-A3',
    project: { name: row.project.name, gfaM2: row.project.gfaM2 },
    variant: { name: row.variant.name, boqFilename: row.variant.boqFilename, ifcFilename: row.variant.ifcFilename },
    lineExtras: new Map([...codes].map(([id, code]) => [id, { code, ifcGlobalIds: guids.get(id) ?? [] }])),
  });
  const { sha256, hmac } = signPayload(payload, secret);
  const [rec] = await db.insert(receipts).values({ variantId, payload, sha256, hmac }).returning();
  return { receipt: rec, envelope: toEnvelope(rec) };
}

export function toEnvelope(rec: typeof receipts.$inferSelect): ReceiptEnvelope {
  return { receipt_id: rec.id, payload: rec.payload as ReceiptEnvelope['payload'], sha256: rec.sha256, hmac: rec.hmac };
}

export async function latestReceipts(variantId: number) {
  return db.select().from(receipts).where(eq(receipts.variantId, variantId)).orderBy(desc(receipts.createdAt)).limit(5);
}

/** Verifier EPD lookup: our cache, plus live Quarry when reachable. */
export function makeEpdLookup(opts: { live: boolean }): EpdLookup {
  return async (source, externalId) => {
    const refs: EpdReference[] = [];
    const cached = await findEpd(source, externalId);
    if (cached) refs.push({ stages: cached.stages, validUntil: cached.validUntil, origin: 'cache' });
    if (opts.live && source === 'quarry' && quarryStatus().online !== false) {
      const productId = Number(externalId.split(':')[0]);
      try {
        const n = normalizeQuarryProduct(await getProduct(productId));
        if (n && n.epd.externalId === externalId) refs.push({ stages: n.stages, validUntil: n.epd.validUntil, origin: 'quarry_live' });
      } catch {
        /* Quarry offline: cache only */
      }
    }
    return refs;
  };
}
