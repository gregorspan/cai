import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { layers, matches, type LineItem } from '@/lib/db/schema';
import type { CanonicalUnit } from '@/lib/calc/units';
import { HttpError } from '@/lib/auth/team';
import { proposeSplit } from './split';
import { layerRows, layersOfLines } from './store';

/**
 * Asks `split_layers` for a build-up row and stores the result as an unconfirmed proposal
 * (replacing an earlier proposal). Refused when the line already has confirmed layers.
 */
export async function proposeLayers(line: LineItem) {
  const existing = await layersOfLines([line.id]);
  if (existing.some((l) => l.confirmed)) throw new HttpError(409, 'This line already has confirmed layers. Discard them first.');
  const res = await proposeSplit({ ...line, unit: line.unit as CanonicalUnit });
  if (!res.ok) throw new HttpError(422, `Could not split this row: ${res.reason}.`);
  return db.transaction(async (tx) => {
    await tx.delete(layers).where(eq(layers.lineItemId, line.id));
    const rows = await tx.insert(layers).values(layerRows(line.id, res.layers, line, false)).returning();
    return { layers: rows, warnings: res.warnings };
  });
}

/**
 * The user accepts the proposed split. The line is from now on matched and calculated per layer, so
 * its own (whole-row) match is removed.
 */
export async function confirmLayers(lineItemId: number) {
  const existing = await layersOfLines([lineItemId]);
  if (!existing.length) throw new HttpError(400, 'Nothing to confirm: this line has no proposed layers.');
  await db.transaction(async (tx) => {
    await tx.update(layers).set({ confirmed: true }).where(eq(layers.lineItemId, lineItemId));
    await tx.delete(matches).where(eq(matches.lineItemId, lineItemId));
  });
}

/** Removes all layers of a line; it is then matched and calculated as one row again. */
export async function discardLayers(lineItemId: number) {
  await db.delete(layers).where(eq(layers.lineItemId, lineItemId));
}

/** User decision on a layer's EPD match. */
export async function decideLayerMatch(lineItemId: number, layerId: number, action: 'confirm' | 'reject') {
  const [layer] = await db.select().from(layers).where(and(eq(layers.id, layerId), eq(layers.lineItemId, lineItemId)));
  if (!layer || !layer.confirmed) throw new HttpError(404, 'Layer not found');
  if (action === 'confirm' && !layer.epdId) throw new HttpError(400, 'Nothing to confirm: this layer has no EPD yet.');
  await db
    .update(layers)
    .set(action === 'confirm' ? { matchStatus: 'confirmed', confidence: 1 } : { matchStatus: 'rejected' })
    .where(eq(layers.id, layerId));
}
