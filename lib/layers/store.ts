import { asc, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { layers, type Layer } from '@/lib/db/schema';
import type { LayerDraft } from './layers';

type Scope = { modelVersionId: number | null };

/** Layer rows to insert for one line item. IFC layers are read from the model, so they start confirmed. */
export function layerRows(lineItemId: number, drafts: LayerDraft[], scope: Scope, confirmed: boolean) {
  return drafts.map((d) => ({
    lineItemId,
    modelVersionId: scope.modelVersionId,
    ifcElementGlobalId: d.ifcElementGlobalId,
    layerIndex: d.layerIndex,
    materialText: d.materialText,
    thicknessM: d.thicknessM,
    quantity: d.quantity,
    unit: d.unit,
    source: d.source,
    confirmed,
  }));
}

/** Layers (confirmed and proposed) of the given line items, in layer order. */
export async function layersOfLines(lineItemIds: number[]): Promise<Layer[]> {
  if (!lineItemIds.length) return [];
  return db.select().from(layers).where(inArray(layers.lineItemId, lineItemIds)).orderBy(asc(layers.lineItemId), asc(layers.layerIndex));
}

