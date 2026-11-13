import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { variants } from '@/lib/db/schema';
import { groupUnmatched } from '@/lib/match/matchLineItem';
import { z } from 'zod';
import { HttpError, handle, parseId, requireLineItem, requireTeam } from '@/lib/auth/team';
import { confirmLayers, decideLayerMatch, discardLayers, proposeLayers } from '@/lib/layers/service';
import { recalculateVariant, resolveVersionId } from '@/lib/variants/calc';

const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('propose') }),
  z.object({ action: z.literal('confirm') }),
  z.object({ action: z.literal('discard') }),
  z.object({ action: z.literal('confirm_match'), layerId: z.number().int().positive() }),
  z.object({ action: z.literal('reject_match'), layerId: z.number().int().positive() }),
]);

/**
 * Layer rows of a line item (issue #2).
 * - propose: the LLM (`split_layers`) proposes a split of a build-up row; quantities are computed in code; stored unconfirmed
 * - confirm: the user accepts the proposal; the line is then matched and calculated per layer
 * - discard: removes the layers; the line is calculated as one row again
 * - confirm_match / reject_match: user decision on one layer's EPD
 * Everything except `propose` recalculates the variant.
 */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { lineItem, variant } = await requireLineItem(teamId, parseId((await params).id));
  if (lineItem.modelVersionId !== (await resolveVersionId(variant.id))) {
    throw new HttpError(409, 'This line belongs to an older version of the variant, which is read-only. Open the latest version to change layers.');
  }
  const body = bodySchema.parse(await req.json());
  switch (body.action) {
    case 'propose': {
      const { layers, warnings } = await proposeLayers(lineItem);
      return NextResponse.json({ ok: true, layers, warnings });
    }
    case 'confirm':
      await confirmLayers(lineItem.id);
      break;
    case 'discard':
      await discardLayers(lineItem.id);
      break;
    case 'confirm_match':
    case 'reject_match':
      await decideLayerMatch(lineItem.id, body.layerId, body.action === 'confirm_match' ? 'confirm' : 'reject');
      break;
  }
  // New (or un-split) rows need an EPD: send the variant back to matching (the client runs the batches).
  const needsMatching = (await groupUnmatched(variant.id)).groups.length > 0;
  if (needsMatching) await db.update(variants).set({ status: 'uploaded', statusMessage: null }).where(eq(variants.id, variant.id));
  const result = await recalculateVariant(variant.id);
  return NextResponse.json({ ok: true, needsMatching, line: result.lines.find((l) => l.lineItemId === lineItem.id), totals: result.totals });
});
