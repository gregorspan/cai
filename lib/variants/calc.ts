import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { ifcElements, lineItems, matches, modelVersions, projects, results, variants, type Layer, type MatchStatus, type ModelVersion } from '@/lib/db/schema';
import { computeVariant, type EngineLayer, type EngineLine, type VariantResult } from '@/lib/calc/engine';
import { layersOfLines } from '@/lib/layers/store';
import type { CanonicalUnit } from '@/lib/calc/units';
import { loadEpds, toEngineEpd, type EpdWithStages } from '@/lib/epd/store';
import { planLedger, resultKey, resultsToStore, type StoredResult } from '@/lib/calc/ledger';
import { pickVersion } from './versions';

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
  /** Layers of the version's lines, confirmed and proposed (only confirmed ones are calculated) */
  layerRows: Layer[];
};

/** Restrict EPD stages to A1-A3 (free plan), on the line's match and on each layer's. */
export function limitStages(lines: EngineLine[], allStages: boolean): EngineLine[] {
  if (allStages) return lines;
  const limit = <T extends { match: EngineLine['match'] }>(l: T): T =>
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
      : l;
  return lines.map((l) => {
    const out = limit(l);
    return l.layers ? { ...out, layers: l.layers.map(limit) } : out;
  });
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
  const layerRows = await layersOfLines(ids);
  const confirmedLayers = layerRows.filter((l) => l.confirmed);
  const layerEpdIds = confirmedLayers.map((l) => l.epdId).filter((x): x is number => x !== null);
  const missing = [...new Set(layerEpdIds)].filter((id) => !epdMap.has(id));
  if (missing.length) for (const [id, e] of await loadEpds(missing)) epdMap.set(id, e);
  const layersByLine = new Map<number, EngineLayer[]>();
  for (const l of confirmedLayers) {
    const epd = l.epdId ? epdMap.get(l.epdId) : undefined;
    const engineLayer: EngineLayer = {
      layerId: l.id,
      layerIndex: l.layerIndex,
      materialText: l.materialText,
      quantity: l.quantity,
      unit: l.unit as CanonicalUnit,
      thicknessM: l.thicknessM,
      match: l.matchStatus ? { status: l.matchStatus, confidence: l.confidence, epd: epd && epd.confirmed ? toEngineEpd(epd) : null } : null,
    };
    layersByLine.set(l.lineItemId, [...(layersByLine.get(l.lineItemId) ?? []), engineLayer]);
  }
  const lines: EngineLine[] = lineRows.map((l) => {
    const m = matchRows.get(l.id);
    const epd = m?.epdId ? epdMap.get(m.epdId) : undefined;
    const lineLayers = layersByLine.get(l.id);
    return {
      ...(lineLayers ? { layers: lineLayers } : {}),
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
  return { lines, epds: epdMap, matchRows, lineRows, layerRows };
}

/**
 * `includeBiogenic` is the display toggle (issue #7, default true = GWP-total). Recalculation,
 * stored results and receipts always use the default.
 */
export async function computeForVariant(variantId: number, opts: { allStages: boolean; versionId?: number | null; includeBiogenic?: boolean }) {
  const [row] = await db
    .select({ gfa: projects.gfaM2 })
    .from(variants)
    .innerJoin(projects, eq(projects.id, variants.projectId))
    .where(eq(variants.id, variantId));
  const data = await loadVariantData(variantId, opts.versionId);
  // `lines` are the engine inputs after the plan's stage limit (what `result` was computed from).
  const lines = limitStages(data.lines, opts.allStages);
  const result = computeVariant(lines, { gfaM2: row?.gfa ?? null, includeBiogenic: opts.includeBiogenic ?? true });
  return { data, result, lines };
}

/**
 * Recomputes the latest version of a variant with all stages, stores conversion results on
 * matches and appends changed rows to that version's `results`: the rows they replace are
 * superseded, never overwritten or deleted. Older versions' rows are not touched.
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
    // Append-only, scoped to the latest version: lock the variant so concurrent recalculations
    // serialise, then insert changed rows and supersede the ones they replace. Stored values are
    // never changed, and other versions' rows are never read or written here.
    await tx.select({ id: variants.id }).from(variants).where(eq(variants.id, variantId)).for('update');
    const stored = await tx
      .select()
      .from(results)
      .where(and(eq(results.variantId, variantId), eq(results.modelVersionId, versionId), eq(results.isCurrent, true)));
    const next = resultsToStore({ variantId, modelVersionId: versionId }, result, (epdId) => data.epds.get(epdId)?.fetchedAt ?? null);
    const plan = planLedger(stored as StoredResult[], next, versionId);
    const now = new Date();
    // Old rows leave "current" before their replacements arrive (one current row per line and stage).
    const supersededIds = plan.supersede.map((x) => x.id);
    if (supersededIds.length)
      await tx.update(results).set({ isCurrent: false, supersededAt: now }).where(inArray(results.id, supersededIds));
    const newIds = new Map<string, number>();
    for (let i = 0; i < plan.insert.length; i += 500) {
      const ins = await tx
        .insert(results)
        .values(plan.insert.slice(i, i + 500).map((r) => ({ ...r, createdAt: now })))
        .returning({ id: results.id, lineItemId: results.lineItemId, stage: results.stage });
      for (const r of ins) newIds.set(resultKey(r), r.id);
    }
    for (const x of plan.supersede) {
      const by = x.replacedBy === null ? undefined : newIds.get(x.replacedBy);
      if (by !== undefined) await tx.update(results).set({ supersededBy: by }).where(eq(results.id, x.id));
    }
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

export type ResultHistoryEntry = Pick<StoredResult, 'id' | 'stage' | 'kgCo2e' | 'calcVersion' | 'methodVersion' | 'epdId' | 'epdVersion' | 'isCurrent' | 'createdAt' | 'supersededAt'>;

/**
 * Stored results of one model version per line item, newest first. `current` holds only
 * `is_current` rows (the ones that count); `history` holds every row including superseded ones,
 * for display. Line items belong to one version, so older versions keep their own ledger.
 */
export async function loadResultLedger(variantId: number, modelVersionId: number): Promise<{
  current: Map<number, ResultHistoryEntry[]>;
  history: Map<number, ResultHistoryEntry[]>;
}> {
  const rows = await db
    .select({
      id: results.id,
      lineItemId: results.lineItemId,
      stage: results.stage,
      kgCo2e: results.kgCo2e,
      calcVersion: results.calcVersion,
      methodVersion: results.methodVersion,
      epdId: results.epdId,
      epdVersion: results.epdVersion,
      isCurrent: results.isCurrent,
      createdAt: results.createdAt,
      supersededAt: results.supersededAt,
    })
    .from(results)
    .where(and(eq(results.variantId, variantId), eq(results.modelVersionId, modelVersionId)))
    .orderBy(desc(results.createdAt), desc(results.id));
  const current = new Map<number, ResultHistoryEntry[]>();
  const history = new Map<number, ResultHistoryEntry[]>();
  for (const { lineItemId, ...r } of rows) {
    history.set(lineItemId, [...(history.get(lineItemId) ?? []), r]);
    if (r.isCurrent) current.set(lineItemId, [...(current.get(lineItemId) ?? []), r]);
  }
  return { current, history };
}
