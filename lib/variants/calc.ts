import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { ifcElements, lineItems, matches, projects, results, variants, type MatchStatus } from '@/lib/db/schema';
import { CALC_VERSION, computeVariant, type EngineLine, type VariantResult } from '@/lib/calc/engine';
import type { CanonicalUnit } from '@/lib/calc/units';
import { loadEpds, toEngineEpd, type EpdWithStages } from '@/lib/epd/store';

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

export async function loadVariantData(variantId: number): Promise<VariantData> {
  const lineRows = await db.select().from(lineItems).where(eq(lineItems.variantId, variantId)).orderBy(asc(lineItems.rowIndex));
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

export async function computeForVariant(variantId: number, opts: { allStages: boolean }) {
  const [row] = await db
    .select({ gfa: projects.gfaM2 })
    .from(variants)
    .innerJoin(projects, eq(projects.id, variants.projectId))
    .where(eq(variants.id, variantId));
  const data = await loadVariantData(variantId);
  const result = computeVariant(limitStages(data.lines, opts.allStages), { gfaM2: row?.gfa ?? null });
  return { data, result };
}

/**
 * Recomputes a variant with all stages, stores conversion results on matches and
 * replaces the variant's rows in `results`. Display-time plan limits are applied separately.
 */
export async function recalculateVariant(variantId: number): Promise<VariantResult> {
  const { data, result } = await computeForVariant(variantId, { allStages: true });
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
    await tx.delete(results).where(eq(results.variantId, variantId));
    const rows = result.lines
      .filter((l) => l.included)
      .flatMap((l) =>
        l.stages.map((s) => ({ variantId, lineItemId: l.lineItemId, stage: s.stage, kgCo2e: s.kgCo2e, calcVersion: CALC_VERSION }))
      );
    for (let i = 0; i < rows.length; i += 500) await tx.insert(results).values(rows.slice(i, i + 500));
  });
  return result;
}

export async function unmatchedLineItems(variantId: number) {
  return db
    .select({ id: lineItems.id, materialText: lineItems.materialText })
    .from(lineItems)
    .leftJoin(matches, eq(matches.lineItemId, lineItems.id))
    .where(and(eq(lineItems.variantId, variantId), isNull(matches.id)))
    .orderBy(asc(lineItems.rowIndex));
}

/** GlobalIds per line item: the BOQ's GlobalId (if present in the IFC) plus elements linked to it. */
export async function ifcIdsByLine(variantId: number): Promise<Map<number, string[]>> {
  const els = await db.select().from(ifcElements).where(eq(ifcElements.variantId, variantId));
  const lines = await db.select({ id: lineItems.id, guid: lineItems.ifcGlobalId }).from(lineItems).where(eq(lineItems.variantId, variantId));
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
