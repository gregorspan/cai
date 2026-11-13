import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { ifcElements, layers, lineItems, modelVersions, variantModels, variants } from '@/lib/db/schema';
import { ifcLayersForLines } from '@/lib/layers/layers';
import { layerRows } from '@/lib/layers/store';
import { parseBoq, type ColumnMapper } from '@/lib/import/boq';
import { parseIfc, type ParsedIfcElement } from '@/lib/import/ifc';
import { inferQuantitySource } from '@/lib/import/quantity-source';
import { ifcElementRows, lineItemRows, nextVersionNumber, sourceFingerprint, type UploadedFile } from './versions';

export { linkElement, type UploadedFile } from './versions';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Parses the uploaded files. IFC problems become a warning; the version then uses the BOQ only. */
async function parseSources(opts: { boq: UploadedFile; ifc?: UploadedFile | null; mapper?: ColumnMapper }) {
  const boq = await parseBoq(opts.boq.data, { mapper: opts.mapper });
  let elements: ParsedIfcElement[] = [];
  let ifcWarning: string | null = null;
  if (opts.ifc) {
    try {
      elements = (await parseIfc(opts.ifc.data)).elements;
      if (elements.length === 0) {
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
  return { boq, elements, ifcWarning };
}

/** Writes one new version (line items, IFC elements, model file) for an existing variant row. */
async function writeVersion(
  tx: Tx,
  variantId: number,
  opts: { boq: UploadedFile; ifc?: UploadedFile | null; note?: string | null },
  parsed: Awaited<ReturnType<typeof parseSources>>
) {
  const existing = await tx.select({ versionNumber: modelVersions.versionNumber }).from(modelVersions).where(eq(modelVersions.variantId, variantId));
  const [version] = await tx
    .insert(modelVersions)
    .values({ variantId, versionNumber: nextVersionNumber(existing), note: opts.note?.trim() || null, ...sourceFingerprint(opts.boq, opts.ifc) })
    .returning();
  const scope = { variantId, modelVersionId: version.id };

  const inserted = parsed.boq.items.length ? await tx.insert(lineItems).values(lineItemRows(parsed.boq, scope, inferQuantitySource({ filename: opts.boq.name }))).returning() : [];

  // Keep the model file for the 3D view (only if it parsed into building elements). One per variant: the latest.
  if (opts.ifc && parsed.elements.length) {
    await tx.delete(variantModels).where(eq(variantModels.variantId, variantId));
    await tx.insert(variantModels).values({ variantId, filename: opts.ifc.name, data: Buffer.from(opts.ifc.data) });
  }

  if (parsed.elements.length) {
    await tx.insert(ifcElements).values(ifcElementRows(parsed.elements, inserted, scope));
    // Line items without an element type take it from their linked IFC element.
    const typeByGuid = new Map(parsed.elements.map((e) => [e.globalId, e.ifcType]));
    for (const li of inserted) {
      if (!li.elementType && li.ifcGlobalId && typeByGuid.has(li.ifcGlobalId)) {
        await tx.update(lineItems).set({ elementType: typeByGuid.get(li.ifcGlobalId)! }).where(eq(lineItems.id, li.id));
      }
    }
    await insertIfcLayers(tx, inserted, parsed.elements, version.id);
  }
  return { version, lineItems: inserted.length };
}

/**
 * Layer rows from the IFC layer sets (IfcMaterialLayerSetUsage) for lines that stand for a whole
 * wall/slab/roof; see ifcLayersForLines(). Read from the model, so they start confirmed.
 */
async function insertIfcLayers(tx: Tx, items: { id: number; ifcGlobalId: string | null }[], elements: ParsedIfcElement[], modelVersionId: number) {
  const rows = [...ifcLayersForLines(items, elements)].flatMap(([lineItemId, drafts]) => layerRows(lineItemId, drafts, { modelVersionId }, true));
  if (rows.length) await tx.insert(layers).values(rows);
}

/** Creates a variant and its version 1 from the uploaded files. */
export async function importVariant(opts: {
  projectId: number;
  name: string;
  boq: UploadedFile;
  ifc?: UploadedFile | null;
  mapper?: ColumnMapper;
  note?: string | null;
}) {
  const parsed = await parseSources(opts);
  return db.transaction(async (tx) => {
    const [variant] = await tx
      .insert(variants)
      .values({
        projectId: opts.projectId,
        name: opts.name,
        boqFilename: opts.boq.name,
        ifcFilename: opts.ifc?.name ?? null,
        status: 'uploaded',
        ifcWarning: parsed.ifcWarning,
      })
      .returning();
    const w = await writeVersion(tx, variant.id, opts, parsed);
    return { variant, version: w.version, lineItems: w.lineItems, ifcElements: parsed.elements.length, ifcWarning: parsed.ifcWarning, skipped: parsed.boq.skipped };
  });
}

/**
 * Re-import: adds a new version to an existing variant instead of overwriting its line items.
 * Older versions, their line items, matches and stored results are left untouched. The variant
 * goes back to `uploaded` so the new version's lines are matched (cached materials match instantly).
 */
export async function importVersion(opts: {
  variantId: number;
  boq: UploadedFile;
  ifc?: UploadedFile | null;
  mapper?: ColumnMapper;
  note?: string | null;
}) {
  const parsed = await parseSources(opts);
  return db.transaction(async (tx) => {
    const w = await writeVersion(tx, opts.variantId, opts, parsed);
    await tx
      .update(variants)
      .set({ boqFilename: opts.boq.name, ifcFilename: opts.ifc?.name ?? null, ifcWarning: parsed.ifcWarning, status: 'uploaded', statusMessage: null })
      .where(eq(variants.id, opts.variantId));
    return { version: w.version, lineItems: w.lineItems, ifcElements: parsed.elements.length, ifcWarning: parsed.ifcWarning, skipped: parsed.boq.skipped };
  });
}

/**
 * Attach (or replace) the IFC model of the variant's latest version, e.g. when it was imported
 * without one. Quantities are unchanged, so no new version is created; elements are (re)linked to
 * the latest version's line items. Older versions keep their elements.
 */
export async function attachModel(variantId: number, ifc: UploadedFile) {
  const parsed = (await parseIfc(ifc.data)).elements;
  if (parsed.length === 0) throw new Error('The IFC file contains no building elements.');
  const [version] = await db.select().from(modelVersions).where(eq(modelVersions.variantId, variantId)).orderBy(desc(modelVersions.versionNumber)).limit(1);
  if (!version) throw new Error('This variant has no imported version yet.');
  const items = await db.select().from(lineItems).where(eq(lineItems.modelVersionId, version.id));
  await db.transaction(async (tx) => {
    await tx.delete(variantModels).where(eq(variantModels.variantId, variantId));
    await tx.insert(variantModels).values({ variantId, filename: ifc.name, data: Buffer.from(ifc.data) });
    await tx.delete(ifcElements).where(and(eq(ifcElements.variantId, variantId), eq(ifcElements.modelVersionId, version.id)));
    await tx.insert(ifcElements).values(ifcElementRows(parsed, items, { variantId, modelVersionId: version.id }));
    if (items.length) await tx.delete(layers).where(and(inArray(layers.lineItemId, items.map((i) => i.id)), eq(layers.source, 'ifc')));
    // Lines split by hand (Excel build-up) keep their layers.
    const split = items.length ? new Set((await tx.select({ id: layers.lineItemId }).from(layers).where(inArray(layers.lineItemId, items.map((i) => i.id)))).map((r) => r.id)) : new Set<number>();
    await insertIfcLayers(tx, items.filter((i) => !split.has(i.id)), parsed, version.id);
    await tx.update(variants).set({ ifcFilename: ifc.name, ifcWarning: null }).where(eq(variants.id, variantId));
  });
  return { elements: parsed.length };
}
