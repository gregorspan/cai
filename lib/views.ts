import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { redirect, notFound } from 'next/navigation';
import { db } from '@/lib/db/drizzle';
import { getUser } from '@/lib/db/queries';
import { ifcElements, lineItems, materialPrices, matches, projects, receipts, teamMembers, variantModels, variants, epds } from '@/lib/db/schema';
import { STAGE_GROUPS, STAGES, type EngineLine, type VariantResult } from '@/lib/calc/engine';
import type { QuantitySources } from '@/lib/calc/montecarlo';
import { STOREY_GROUPS, aggregateByStorey, elementsByLine, type StoreyRow } from '@/lib/calc/storeys';
import { getEntitlements } from '@/lib/entitlements';
import { computeForVariant, loadResultLedger, versionsFor } from '@/lib/variants/calc';
import { quarryStatus } from '@/lib/quarry/client';
import { assessVariant } from '@/lib/completeness/load';
import type { CompletenessSummary } from '@/lib/completeness/detect';

export async function pageTeam() {
  const user = await getUser();
  if (!user) redirect('/sign-in');
  const [m] = await db.select({ teamId: teamMembers.teamId }).from(teamMembers).where(eq(teamMembers.userId, user.id)).limit(1);
  if (!m) redirect('/sign-in');
  const ent = await getEntitlements(m.teamId);
  return { user, teamId: m.teamId, ent };
}

export async function projectsForTeam(teamId: number) {
  const ps = await db.select().from(projects).where(eq(projects.teamId, teamId)).orderBy(desc(projects.createdAt));
  const vs = ps.length ? await db.select().from(variants).where(inArray(variants.projectId, ps.map((p) => p.id))) : [];
  return ps.map((p) => ({ ...p, variants: vs.filter((v) => v.projectId === p.id) }));
}

export type VariantSummary = {
  id: number;
  name: string;
  status: string;
  statusMessage: string | null;
  boqFilename: string | null;
  ifcFilename: string | null;
  ifcWarning: string | null;
  result: VariantResult | null;
  /** Missing-data summary of the latest version (#23); null until the variant is ready */
  completeness: CompletenessSummary | null;
  /** Engine inputs the result was computed from (for the Monte Carlo ranges, #8) */
  lines: EngineLine[] | null;
  /** Quantity source per line item and layer, which picks the Monte Carlo quantity range */
  quantitySources: QuantitySources | null;
};

export async function projectView(teamId: number, projectId: number, allStages: boolean, includeBiogenic = true) {
  const [project] = await db.select().from(projects).where(and(eq(projects.id, projectId), eq(projects.teamId, teamId)));
  if (!project) notFound();
  const vs = await db.select().from(variants).where(eq(variants.projectId, projectId)).orderBy(asc(variants.id));
  const summaries: VariantSummary[] = [];
  const computed = new Map<number, Awaited<ReturnType<typeof computeForVariant>>>();
  for (const v of vs) if (v.status === 'ready') computed.set(v.id, await computeForVariant(v.id, { allStages, includeBiogenic }));
  for (const v of vs) {
    const c = computed.get(v.id);
    let completeness: CompletenessSummary | null = null;
    if (c) {
      const versionId = c.data.lineRows[0]?.modelVersionId ?? -1;
      const els = await db.select().from(ifcElements).where(and(eq(ifcElements.variantId, v.id), eq(ifcElements.modelVersionId, versionId)));
      const siblingTotalsKg = [...computed.entries()].filter(([id]) => id !== v.id).map(([, o]) => o.result.totals['A1-A3']);
      completeness = assessVariant({ data: c.data, result: c.result, elements: els, allStages, siblingTotalsKg }).summary;
    }
    summaries.push({
      completeness,
      id: v.id,
      name: v.name,
      status: v.status,
      statusMessage: v.statusMessage,
      boqFilename: v.boqFilename,
      ifcFilename: v.ifcFilename,
      ifcWarning: v.ifcWarning,
      result: c?.result ?? null,
      lines: c?.lines ?? null,
      quantitySources: c
        ? {
            lines: Object.fromEntries(c.data.lineRows.map((l) => [l.id, l.source])),
            layers: Object.fromEntries(c.data.layerRows.map((l) => [l.id, l.source])),
          }
        : null,
    });
  }
  return { project, variants: summaries };
}

/** `versionNumber`: which model version to show (read-only if not the latest); default latest. */
export async function variantView(teamId: number, projectId: number, variantId: number, allStages: boolean, versionNumber?: number | null, includeBiogenic = true) {
  const [row] = await db
    .select({ variant: variants, project: projects })
    .from(variants)
    .innerJoin(projects, eq(projects.id, variants.projectId))
    .where(and(eq(variants.id, variantId), eq(projects.id, projectId), eq(projects.teamId, teamId)));
  if (!row) notFound();
  const { versions, version, isLatest } = await versionsFor(variantId, versionNumber);
  const versionId = version?.id ?? -1;
  const { data, result } = await computeForVariant(variantId, { allStages, versionId, includeBiogenic });
  const els = await db
    .select()
    .from(ifcElements)
    .where(and(eq(ifcElements.variantId, variantId), eq(ifcElements.modelVersionId, versionId)))
    .orderBy(asc(ifcElements.ifcType), asc(ifcElements.tag));
  const recs = await db.select().from(receipts).where(eq(receipts.variantId, variantId)).orderBy(desc(receipts.createdAt)).limit(5);
  const [model] = await db.select({ filename: variantModels.filename }).from(variantModels).where(eq(variantModels.variantId, variantId));
  const byStorey = els.length ? aggregateByStorey(result.lines, elementsByLine(data.lineRows, els), result.byStageGroup) : [];
  const ledger = await loadResultLedger(variantId, versionId);
  return { ...row, data, result, ledger, ifcElements: els, byStorey, receipts: recs, quarry: quarryStatus(), modelFilename: model?.filename ?? null, versions, version, isLatest };
}

/** Chart rows for the per-storey stacked bars; series are the stage groups with any carbon. */
export function storeyChartData(rows: StoreyRow[]) {
  const series = STOREY_GROUPS.filter((g) => rows.some((r) => r.groups[g.key] !== 0)).map((g) => ({ key: g.key, label: g.label }));
  const data = rows.map((r) => ({ storey: r.elevation === null ? r.name : `${r.name} (${r.elevation} m)`, ...r.groups }));
  return { series, data };
}

export function stageGroupData(result: VariantResult) {
  return STAGE_GROUPS.map((g) => ({ key: g.key, label: g.label, value: result.byStageGroup[g.key] }));
}

/**
 * One bar group per module (A1-A3 … C4, then D). `value` is what counts with the current toggle;
 * `biogenic` is the biogenic part, shown as its own bar only when biogenic carbon is included, so
 * the A1–A3 uptake and its C3/C4 release are visible (issue #7). With it included, `nonBiogenic`
 * is the rest (fossil + luluc, and GWP-total of lines without a split), so the two add up to `value`.
 */
export function moduleChartData(result: VariantResult, allStages: boolean) {
  const shown = allStages ? STAGES : (['A1-A3'] as const);
  return shown.map((stage) => {
    const value = result.byStage[stage];
    const biogenic = result.biogenic.included ? result.biogenic.byStage[stage] : 0;
    return { stage, value, nonBiogenic: value - biogenic, biogenic, isD: stage === 'D' };
  });
}

/** EPDs used by the team's variants, with their prices (dashboard/prices). */
export async function pricedMaterials(teamId: number) {
  const rows = await db
    .selectDistinct({
      epdId: epds.id,
      source: epds.source,
      externalId: epds.externalId,
      productName: epds.productName,
      declaredUnit: epds.declaredUnit,
      unit: lineItems.unit,
      material: lineItems.materialText,
    })
    .from(matches)
    .innerJoin(epds, eq(epds.id, matches.epdId))
    .innerJoin(lineItems, eq(lineItems.id, matches.lineItemId))
    .innerJoin(variants, eq(variants.id, lineItems.variantId))
    .innerJoin(projects, eq(projects.id, variants.projectId))
    .where(eq(projects.teamId, teamId));
  const prices = await db.select().from(materialPrices).where(eq(materialPrices.teamId, teamId));
  const seen = new Map<string, { key: string; productName: string; materials: string[]; unit: string; price: number | null }>();
  for (const r of rows) {
    const key = `${r.source}:${r.externalId}`;
    const cur = seen.get(key) ?? { key, productName: r.productName, materials: [], unit: r.unit, price: prices.find((p) => p.materialKey === key)?.eurPerUnit ?? null };
    if (!cur.materials.includes(r.material)) cur.materials.push(r.material);
    seen.set(key, cur);
  }
  return [...seen.values()].sort((a, b) => a.productName.localeCompare(b.productName));
}
