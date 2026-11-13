import { desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { lineItems, receipts, variants, projects } from '@/lib/db/schema';
import { optionalEnv } from '@/lib/env';
import { getEntitlements } from '@/lib/entitlements';
import { computeForVariant, ifcIdsByLine } from '@/lib/variants/calc';
import { findEpd } from '@/lib/epd/store';
import { getProduct, quarryStatus } from '@/lib/quarry/client';
import { normalizeQuarryProduct } from '@/lib/quarry/normalize';
import { payloadMatchesHash, signPayload } from './canonical';
import { buildReceiptPayload, type ReceiptEnvelope } from './receipt';
import type { EpdLookup, EpdReference } from './verify';

/**
 * The receipt payload for the latest version of a variant at `generatedAt`; `signed` follows the
 * team's plan. Shared by `createReceipt` and `currentReceipt` (report export, #12).
 */
export async function receiptPayloadFor(variantId: number, teamId: number, generatedAt: string) {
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
    generatedAt,
    signed,
    stageScope: ent.allStages ? 'all' : 'A1-A3',
    project: { name: row.project.name, gfaM2: row.project.gfaM2 },
    variant: { name: row.variant.name, boqFilename: row.variant.boqFilename, ifcFilename: row.variant.ifcFilename },
    lineExtras: new Map([...codes].map(([id, code]) => [id, { code, ifcGlobalIds: guids.get(id) ?? [] }])),
  });
  return { payload, secret };
}

export async function createReceipt(variantId: number, teamId: number) {
  const { payload, secret } = await receiptPayloadFor(variantId, teamId, new Date().toISOString());
  const { sha256, hmac } = signPayload(payload, secret);
  const [rec] = await db.insert(receipts).values({ variantId, payload, sha256, hmac }).returning();
  return { receipt: rec, envelope: toEnvelope(rec) };
}

/**
 * The latest receipt of a variant if it still describes the current calculation, else a new one
 * (report export, #12). The check is exact: the payload is rebuilt with the stored receipt's
 * timestamp and must hash to its SHA-256, so any changed line, EPD, quantity or plan gives a new
 * receipt.
 */
export async function currentReceipt(variantId: number, teamId: number) {
  const [latest] = await latestReceipts(variantId);
  const at = latest ? (latest.payload as { generated_at?: unknown }).generated_at : undefined;
  if (latest && typeof at === 'string') {
    const { payload } = await receiptPayloadFor(variantId, teamId, at);
    if (payloadMatchesHash(payload, latest.sha256)) return { receipt: latest, created: false };
  }
  return { receipt: (await createReceipt(variantId, teamId)).receipt, created: true };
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
