import { and, eq, ne } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { ifcElements, variants, type IfcElement } from '@/lib/db/schema';
import type { VariantResult } from '@/lib/calc/engine';
import { todayIso } from '@/lib/epd/quality';
import { computeForVariant, type VariantData } from '@/lib/variants/calc';
import { comparisonGap } from './compare';
import { assessCompleteness, type Assessment, type LongTermInputs } from './detect';
import { buildFacts } from './facts';

/**
 * Missing-data assessment of one variant version, computed on the fly from data already loaded
 * for the page (no stored state). `siblingTotalsKg`: counted A1-A3 of the project's other ready
 * variants, used for the "could change the comparison" rule. `longTerm` stays undefined until the
 * whole-life assessment (#16) supplies service lives and operational energy.
 */
export function assessVariant(opts: {
  data: VariantData;
  result: VariantResult;
  elements: IfcElement[];
  allStages: boolean;
  siblingTotalsKg?: number[];
  longTerm?: LongTermInputs | null;
}): Assessment {
  const { lineFacts, elements } = buildFacts(opts.data.lineRows, opts.data.layerRows, opts.elements);
  const counted = opts.result.lines.filter((l) => l.included).reduce((a, l) => a + (l.a1a3 ?? 0), 0);
  return assessCompleteness({
    lines: opts.result.lines,
    lineFacts,
    elements,
    stageScope: opts.allStages ? 'all' : 'A1-A3',
    today: todayIso(),
    longTerm: opts.longTerm,
    comparisonGapKg: comparisonGap(counted, opts.siblingTotalsKg ?? []),
  });
}

/** IFC elements of one version. */
export async function elementsOfVersion(variantId: number, versionId: number) {
  return db.select().from(ifcElements).where(and(eq(ifcElements.variantId, variantId), eq(ifcElements.modelVersionId, versionId)));
}

/** Counted A1-A3 totals of the other ready variants of the project (latest versions). */
export async function siblingTotals(projectId: number, variantId: number): Promise<number[]> {
  const others = await db
    .select({ id: variants.id })
    .from(variants)
    .where(and(eq(variants.projectId, projectId), ne(variants.id, variantId), eq(variants.status, 'ready')));
  const out: number[] = [];
  for (const o of others) out.push((await computeForVariant(o.id, { allStages: false })).result.totals['A1-A3']);
  return out;
}
