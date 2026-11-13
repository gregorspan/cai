import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { ifcElements, lineItems, matches, modelVersions, projects, results, variants, type MatchStatus, type ModelVersion } from '@/lib/db/schema';
import { CALC_VERSION, computeVariant, type EngineLine, type VariantResult } from '@/lib/calc/engine';
import type { CanonicalUnit } from '@/lib/calc/units';
import { loadEpds, toEngineEpd, type EpdWithStages } from '@/lib/epd/store';
import { pickVersion, resultRows } from './versions';

/** All versions of a variant, newest first. */
export async function listVersions(variantId: number): Promise<ModelVersion[]> {
  return db.select().from(modelVersions).where(eq(modelVersions.variantId, variantId)).orderBy(desc(modelVersions.versionNumber));
}

/**
 * Id of the version to work on: `versionId` if given, else the latest. -1 when the variant has
 * no versions (matches no rows).
 */
export async function resolveVersionId(variantId: number, versionId?: number | null): Promise<number> {
  if (versionId != null) return versionId;
  const [v] = await db.select({ id: modelVersions.id }).from(modelVersions).where(eq(modelVersions.variantId, variantId)).orderBy(desc(modelVersions.versionNumber)).limit(1);
  return v?.id ?? -1;
}

/** Versions of a variant plus the one to show (`requested` version number, else the latest). */
export async function versionsFor(variantId: number, requested?: number | null) {
  const versions = await listVersions(variantId);
  return { versions, ...pickVersion(versions, requested) };
}

export type VariantData = {
  lines: EngineLine[];
  epds: Map<number, EpdWithStages>;
  matchRows: Map<number, typeof matches.$inferSelect>;
  lineRows: (typeof lineItems.$inferSelect)[];
};

/** Restrict EPD stages to A1-A3 (free plan). */
export function limitStages(lines: EngineLine[], allStages: boolean): EngineLine[] {
  if (allStages) return lines;
  return lines.map((l) =>
    l.match?.epd
      ? {
          ...l,
          match: {
            ...l.match,
            epd: {
              ...l.match.epd,
              stages: l.match.epd.stages['A1-A3'] === undefined ? {} : { 'A1-A3': l.match.epd.stages['A1-A3'] },
            },
          },
        }
      : l
  );
}

/** Line items, matches and EPDs of one version (default: the latest). */
export async function loadVariantData(variantId: number, versionId?: number | null): Promise<VariantData> {
  const vid = await resolveVersionId(variantId, versionId);
  const lineRows = await db
    .select()
    .from(lineItems)
    .where(and(eq(lineItems.variantId, variantId), eq(lineItems.modelVersionId, vid)))
    .orderBy(asc(lineItems.rowIndex));
  const ids = lineRows.map((l) => l.id);
  const matchList = ids.length ? await db.select().from(matches).where(inArray(matches.lineItemId, ids)) : [];
  const matchRows = new Map(matchList.map((m) => [m.lineItemId, m]));
  const epdMap = await loadEpds([...new Set(matchList.map((m) => m.epdId).filter((x): x is number => x !== null))]);
  const lines: EngineLine[] = lineRows.map((l) => {
    const m = matchRows.get(l.id);
    const epd = m?.epdId ? epdMap.get(m.epdId) : undefined;
    return {
      lineItemId: l.id,
      rowIndex: l.rowIndex,
      description: l.description,
      materialText: l.materialText,
      elementType: l.elementType,
      quantity: l.quantity,
      unit: l.unit as CanonicalUnit,
      thicknessM: l.thicknessM,
      densityKgM3: l.densityKgM3,
      match: m
        ? {
            status: ((m.decidedStatus ?? m.status) as MatchStatus) ?? 'no_match',
            confidence: m.confidence,
            epd: epd && epd.confirmed ? toEngineEpd(epd) : null,
          }
        : null,
    };
  });
  return { lines, epds: epdMap, matchRows, lineRows };
}

export async function computeForVariant(variantId: number, opts: { allStages: boolean; versionId?: number | null }) {
  const [row] = await db
    .select({ gfa: projects.gfaM2 })
    .from(variants)
    .innerJoin(projects, eq(projects.id, variants.projectId))
    .where(eq(variants.id, variantId));
  const data = await loadVariantData(variantId, opts.versionId);
  const result = computeVariant(limitStages(data.lines, opts.allStages), { gfaM2: row?.gfa ?? null });
  return { data, result };
}

/**
 * Recomputes the latest version of a variant with all stages, stores conversion results on
 * matches and replaces that version's rows in `results` (older versions keep theirs).
 * Display-time plan limits are applied separately.
 */
export async function recalculateVariant(variantId: number): Promise<VariantResult> {
  const versionId = await resolveVersionId(variantId);
  const { data, result } = await computeForVariant(variantId, { allStages: true, versionId });
  await db.transaction(async (tx) => {
    for (const r of result.lines) {
      const m = data.matchRows.get(r.lineItemId);
      if (!m) continue;
      const decided = (m.decidedStatus ?? m.status) as MatchStatus;
      const status: MatchStatus =
        (decided === 'auto' || decided === 'confirmed') && !r.conversion.ok && r.epd ? 'needs_review' : decided;
      await tx
        .update(matches)
        .set({
          conversionFactor: r.conversion.ok ? r.conversion.factor : null,
          conversionNote: r.conversion.note || null,
          status,
          updatedAt: new Date(),
        })
        .where(eq(matches.id, m.id));
    }
    // Same rule as replaceVersionResults(): only this version's rows are replaced.
    await tx.delete(results).where(and(eq(results.variantId, variantId), eq(results.modelVersionId, versionId)));
    const rows = resultRows(result.lines, { variantId, modelVersionId: versionId }, CALC_VERSION);
    for (let i = 0; i < rows.length; i += 500) await tx.insert(results).values(rows.slice(i, i + 500));
  });
  return result;
}

export async function unmatchedLineItems(variantId: number) {
  const vid = await resolveVersionId(variantId);
  return db
    .select({ id: lineItems.id, materialText: lineItems.materialText })
    .from(lineItems)
    .leftJoin(matches, eq(matches.lineItemId, lineItems.id))
    .where(and(eq(lineItems.variantId, variantId), eq(lineItems.modelVersionId, vid), isNull(matches.id)))
    .orderBy(asc(lineItems.rowIndex));
}

/** GlobalIds per line item of one version (default: latest): the BOQ's GlobalId (if present in the IFC) plus elements linked to it. */
export async function ifcIdsByLine(variantId: number, versionId?: number | null): Promise<Map<number, string[]>> {
  const vid = await resolveVersionId(variantId, versionId);
  const els = await db.select().from(ifcElements).where(and(eq(ifcElements.variantId, variantId), eq(ifcElements.modelVersionId, vid)));
  const lines = await db
    .select({ id: lineItems.id, guid: lineItems.ifcGlobalId })
    .from(lineItems)
    .where(and(eq(lineItems.variantId, variantId), eq(lineItems.modelVersionId, vid)));
  const known = new Set(els.map((e) => e.globalId));
  const out = new Map<number, string[]>();
  for (const l of lines) if (l.guid && known.has(l.guid)) out.set(l.id, [l.guid]);
  for (const e of els) {
    if (!e.lineItemId) continue;
    const cur = out.get(e.lineItemId) ?? [];
    if (!cur.includes(e.globalId)) out.set(e.lineItemId, [...cur, e.globalId]);
  }
  return out;
}
