import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { epds, matches, type MatchStatus } from '@/lib/db/schema';
import { HttpError, handle, parseId, requireLineItem, requireTeam } from '@/lib/auth/team';
import { getProduct } from '@/lib/quarry/client';
import { normalizeQuarryProduct } from '@/lib/quarry/normalize';
import { upsertEpd } from '@/lib/epd/store';
import { fetchSoda4lcaEpd, parseSoda4lcaExternalId, Soda4lcaUnavailableError } from '@/lib/epd/soda4lca';
import { recalculateVariant, resolveVersionId } from '@/lib/variants/calc';

const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('confirm') }),
  z.object({ action: z.literal('reject') }),
  z.object({ action: z.literal('choose_quarry'), quarryProductId: z.number().int().positive() }),
  z.object({ action: z.literal('choose_soda4lca'), externalId: z.string().regex(/^[0-9a-f-]{36}(:\d+\.\d+\.\d+)?$/i) }),
  z.object({ action: z.literal('choose_epd'), epdId: z.number().int().positive() }),
]);

/** User override on a line: confirm, reject, or pick another EPD. Always recalculates the variant. */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { lineItem, variant } = await requireLineItem(teamId, parseId((await params).id));
  if (lineItem.modelVersionId !== (await resolveVersionId(variant.id))) {
    throw new HttpError(409, 'This line belongs to an older version of the variant, which is read-only. Open the latest version to change matches.');
  }
  const body = bodySchema.parse(await req.json());
  const [existing] = await db.select().from(matches).where(eq(matches.lineItemId, lineItem.id));

  let epdId: number | null = existing?.epdId ?? null;
  let status: MatchStatus;
  let reasoning = existing?.reasoning ?? null;
  switch (body.action) {
    case 'confirm':
      if (!epdId) throw new HttpError(400, 'Nothing to confirm: this line has no EPD. Choose one first.');
      status = 'confirmed';
      break;
    case 'reject':
      status = 'rejected';
      break;
    case 'choose_quarry': {
      const n = normalizeQuarryProduct(await getProduct(body.quarryProductId));
      if (!n) throw new HttpError(422, 'This Quarry product has no GWP data');
      epdId = await upsertEpd(n.epd, n.stages, {}, n.gwpSplit);
      status = 'confirmed';
      reasoning = 'Chosen by user.';
      break;
    }
    case 'choose_soda4lca': {
      const { uuid, version } = parseSoda4lcaExternalId(body.externalId);
      const n = await fetchSoda4lcaEpd(uuid, version).catch((e) => {
        throw e instanceof Soda4lcaUnavailableError ? new HttpError(503, e.message) : e;
      });
      if (!n) throw new HttpError(422, 'This soda4LCA dataset has no GWP data');
      epdId = await upsertEpd(n.epd, n.stages, {}, n.gwpSplit);
      status = 'confirmed';
      reasoning = 'Chosen by user (soda4LCA).';
      break;
    }
    case 'choose_epd': {
      const [e] = await db.select().from(epds).where(eq(epds.id, body.epdId));
      if (!e || (e.teamId !== null && e.teamId !== teamId)) throw new HttpError(404, 'EPD not found');
      if (!e.confirmed) await db.update(epds).set({ confirmed: true }).where(eq(epds.id, e.id));
      epdId = e.id;
      status = 'confirmed';
      reasoning = e.source === 'pdf' ? 'EPD extracted from an uploaded PDF and confirmed by user.' : 'Chosen by user.';
      break;
    }
  }
  const values = { epdId, status, decidedStatus: status, reasoning, confidence: status === 'confirmed' ? 1 : existing?.confidence ?? 0, updatedAt: new Date() };
  if (existing) await db.update(matches).set(values).where(eq(matches.id, existing.id));
  else await db.insert(matches).values({ lineItemId: lineItem.id, ...values });

  const result = await recalculateVariant(variant.id);
  const line = result.lines.find((l) => l.lineItemId === lineItem.id);
  return NextResponse.json({ ok: true, line, totals: result.totals });
});
