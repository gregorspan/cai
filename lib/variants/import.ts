import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { ifcElements, lineItems, variantModels, variants, type LineItem } from '@/lib/db/schema';
import { parseBoq, type ColumnMapper } from '@/lib/import/boq';
import { parseIfc, type ParsedIfcElement } from '@/lib/import/ifc';
import { LINK_THRESHOLD, tokenOverlap } from '@/lib/text/similarity';

export type UploadedFile = { name: string; data: Uint8Array };

/** Picks the line item an IFC element links to. Exact GlobalId first, then material-name overlap. */
export function linkElement(
  el: ParsedIfcElement,
  items: Pick<LineItem, 'id' | 'rowIndex' | 'ifcGlobalId' | 'materialText' | 'description'>[]
): { lineItemId: number; method: 'global_id' | 'material' } | null {
  const byGuid = items.filter((i) => i.ifcGlobalId === el.globalId).sort((a, b) => a.rowIndex - b.rowIndex);
  if (byGuid.length) {
    // Prefer the layer whose material is the element's first material (structural layer order).
    const primary = byGuid.find((i) => el.materialNames.includes(i.materialText)) ?? byGuid[0];
    return { lineItemId: primary.id, method: 'global_id' };
  }
  let best: { id: number; score: number; row: number } | null = null;
  for (const i of items) {
    if (i.ifcGlobalId) continue; // rows that name another element are not candidates
    const score = Math.max(0, ...el.materialNames.map((m) => tokenOverlap(m, i.materialText)));
    if (score >= LINK_THRESHOLD && (!best || score > best.score || (score === best.score && i.rowIndex < best.row))) {
      best = { id: i.id, score, row: i.rowIndex };
    }
  }
  return best ? { lineItemId: best.id, method: 'material' } : null;
}

export async function importVariant(opts: {
  projectId: number;
  name: string;
  boq: UploadedFile;
  ifc?: UploadedFile | null;
  mapper?: ColumnMapper;
}) {
  const boq = await parseBoq(opts.boq.data, { mapper: opts.mapper });

  let ifcElementsParsed: ParsedIfcElement[] = [];
  let ifcWarning: string | null = null;
  if (opts.ifc) {
    try {
      ifcElementsParsed = (await parseIfc(opts.ifc.data)).elements;
      if (ifcElementsParsed.length === 0) {
        ifcWarning = 'The IFC file contains no building elements; the variant uses the bill of quantities only.';
        console.warn(`[import] ${ifcWarning}`);
      }
    } catch (e) {
      ifcWarning = `IFC could not be parsed (${(e as Error).message}); the variant uses the bill of quantities only.`;
      console.warn(`[import] ${ifcWarning}`);
    }
  } else {
    ifcWarning = 'No IFC uploaded; the variant uses the bill of quantities only.';
  }

  return db.transaction(async (tx) => {
    const [variant] = await tx
      .insert(variants)
      .values({
        projectId: opts.projectId,
        name: opts.name,
        boqFilename: opts.boq.name,
        ifcFilename: opts.ifc?.name ?? null,
        status: 'uploaded',
        ifcWarning,
      })
      .returning();

    const inserted = await tx
      .insert(lineItems)
      .values(
        boq.items.map((it) => ({
          variantId: variant.id,
          rowIndex: it.rowIndex,
          code: it.code,
          description: it.description,
          materialText: it.materialText,
          quantity: it.quantity,
          unit: it.unit,
          rawUnit: it.rawUnit,
          thicknessM: it.thicknessM,
          densityKgM3: it.densityKgM3,
          ifcGlobalId: it.ifcGlobalId,
          elementType: it.elementType,
          rawJson: { sheet: boq.sheetName, mapping: boq.mappingSource, row: it.raw },
        }))
      )
      .returning();

    // Keep the model file for the 3D view (only if it parsed into building elements).
    if (opts.ifc && ifcElementsParsed.length) {
      await tx.insert(variantModels).values({ variantId: variant.id, filename: opts.ifc.name, data: Buffer.from(opts.ifc.data) });
    }

    if (ifcElementsParsed.length) {
      await tx.insert(ifcElements).values(
        ifcElementsParsed.map((el) => {
          const link = linkElement(el, inserted);
          return {
            variantId: variant.id,
            globalId: el.globalId,
            ifcType: el.ifcType,
            name: el.name,
            tag: el.tag,
            materialNames: el.materialNames,
            volumeM3: el.volumeM3,
            areaM2: el.areaM2,
            lineItemId: link?.lineItemId ?? null,
            linkMethod: link?.method ?? null,
          };
        })
      );
      // Line items without an element type take it from their linked IFC element.
      const typeByGuid = new Map(ifcElementsParsed.map((e) => [e.globalId, e.ifcType]));
      for (const li of inserted) {
        if (!li.elementType && li.ifcGlobalId && typeByGuid.has(li.ifcGlobalId)) {
          await tx.update(lineItems).set({ elementType: typeByGuid.get(li.ifcGlobalId)! }).where(eq(lineItems.id, li.id));
        }
      }
    }
    return { variant, lineItems: inserted.length, ifcElements: ifcElementsParsed.length, ifcWarning, skipped: boq.skipped };
  });
}

/**
 * Attach (or replace) the IFC model of an existing variant, e.g. when it was imported without one.
 * Quantities are unchanged; elements are (re)linked to the variant's existing line items.
 */
export async function attachModel(variantId: number, ifc: UploadedFile) {
  const parsed = (await parseIfc(ifc.data)).elements;
  if (parsed.length === 0) throw new Error('The IFC file contains no building elements.');
  const items = await db.select().from(lineItems).where(eq(lineItems.variantId, variantId));
  await db.transaction(async (tx) => {
    await tx.delete(variantModels).where(eq(variantModels.variantId, variantId));
    await tx.insert(variantModels).values({ variantId, filename: ifc.name, data: Buffer.from(ifc.data) });
    await tx.delete(ifcElements).where(eq(ifcElements.variantId, variantId));
    await tx.insert(ifcElements).values(
      parsed.map((el) => {
        const link = linkElement(el, items);
        return {
          variantId,
          globalId: el.globalId,
          ifcType: el.ifcType,
          name: el.name,
          tag: el.tag,
          materialNames: el.materialNames,
          volumeM3: el.volumeM3,
          areaM2: el.areaM2,
          lineItemId: link?.lineItemId ?? null,
          linkMethod: link?.method ?? null,
        };
      })
    );
    await tx.update(variants).set({ ifcFilename: ifc.name, ifcWarning: null }).where(eq(variants.id, variantId));
  });
  return { elements: parsed.length };
}
