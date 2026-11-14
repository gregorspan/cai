/**
 * Assembles a full certification readiness assessment from the pure engines:
 * evaluation (./evaluate) → scoring (./scoring) → forecast → actions (./recommend).
 * Also compares two assessments to show what a scenario change affects (spec §9.2).
 */
import { evaluateScheme, type EvaluationInput } from './evaluate';
import { forecast, totals, type Forecast, type PointTotals } from './scoring';
import { allActions, type CertificationAction, type LinkContext } from './recommend';
import type { AssessmentStatus, CertificationScheme, CriterionResult } from './types';

export type ReadinessAssessment = {
  scheme: Pick<CertificationScheme, 'id' | 'name' | 'systemName' | 'version' | 'projectType' | 'catalogVersion' | 'edition' | 'totalPoints' | 'levels' | 'categories' | 'mprs' | 'gaps' | 'disclaimer'>;
  results: CriterionResult[];
  totals: PointTotals;
  forecast: Forecast;
  actions: CertificationAction[];
  /** Share of criteria that are no longer NOT_ASSESSED / MISSING_DATA */
  dataCompletenessPct: number;
  counts: Record<AssessmentStatus, number>;
};

export function assess(input: EvaluationInput, targetLevel: string | null, ctx: LinkContext): ReadinessAssessment {
  const results = evaluateScheme(input);
  const t = totals(input.scheme, results);
  const counts = Object.fromEntries(
    (['NOT_ASSESSED', 'MISSING_DATA', 'EVIDENCE_SUBMITTED', 'AUTO_CHECK_PASSED', 'NOT_MET', 'NEEDS_EXPERT_REVIEW', 'NOT_APPLICABLE', 'OFFICIALLY_CONFIRMED'] as AssessmentStatus[]).map((s) => [
      s,
      results.filter((r) => r.status === s).length,
    ])
  ) as Record<AssessmentStatus, number>;
  const open = counts.NOT_ASSESSED + counts.MISSING_DATA;
  const s = input.scheme;
  return {
    scheme: {
      id: s.id,
      name: s.name,
      systemName: s.systemName,
      version: s.version,
      projectType: s.projectType,
      catalogVersion: s.catalogVersion,
      edition: s.edition,
      totalPoints: s.totalPoints,
      levels: s.levels,
      categories: s.categories,
      mprs: s.mprs,
      gaps: s.gaps,
      disclaimer: s.disclaimer,
    },
    results,
    totals: t,
    forecast: forecast(s, results, t, targetLevel),
    actions: allActions(results, ctx),
    dataCompletenessPct: results.length ? ((results.length - open) / results.length) * 100 : 0,
    counts,
  };
}

export type CriterionChange = {
  code: string;
  name: string;
  before: AssessmentStatus;
  after: AssessmentStatus;
  potentialBefore: number;
  potentialAfter: number;
  /** Requirement detail lines that changed */
  changes: string[];
};

export type ScenarioImpact = {
  changed: CriterionChange[];
  /** Criteria whose status, points and requirements are identical */
  unchangedCount: number;
  gwp: { beforeKg: number | null; afterKg: number | null; deltaKg: number | null; basis: string };
  statements: string[];
};

const designKg = (a: ReadinessAssessment): number | null => {
  const f = a.results.find((r) => r.criterion.evaluator === 'embodied_carbon_quantify')?.evaluator?.facts;
  return typeof f?.totalA1a3Kg === 'number' ? f.totalA1a3Kg : null;
};

/**
 * What changes when another design variant is assessed instead of the current one. The original
 * assessment is not modified; only criteria that depend on project data can change.
 */
export function scenarioImpact(before: ReadinessAssessment, after: ReadinessAssessment): ScenarioImpact {
  const changed: CriterionChange[] = [];
  for (const b of before.results) {
    const a = after.results.find((x) => x.criterion.code === b.criterion.code);
    if (!a) continue;
    const details = a.requirements
      .map((q) => ({ q, prev: b.requirements.find((p) => p.id === q.id) }))
      .filter(({ q, prev }) => !prev || prev.outcome !== q.outcome || prev.detail !== q.detail)
      .map(({ q }) => `${q.label}: ${q.detail}`);
    if (a.status !== b.status || a.points.potential !== b.points.potential || details.length)
      changed.push({ code: b.criterion.code, name: b.criterion.name, before: b.status, after: a.status, potentialBefore: b.points.potential, potentialAfter: a.points.potential, changes: details });
  }
  const beforeKg = designKg(before);
  const afterKg = designKg(after);
  const deltaKg = beforeKg !== null && afterKg !== null ? afterKg - beforeKg : null;
  const statements: string[] = [];
  if (deltaKg !== null) statements.push(`Counted A1–A3 in the MRp2 scope changes by ${(deltaKg / 1000).toFixed(1)} t CO₂e (${deltaKg <= 0 ? 'lower' : 'higher'}).`);
  if (!changed.length) statements.push('No criterion assessment changes with this scenario.');
  else statements.push(`${changed.length} criteria change; ${before.results.length - changed.length} are unaffected.`);
  statements.push('Scenario results are not recognised credit achievements; they show how readiness would change.');
  return { changed, unchangedCount: before.results.length - changed.length, gwp: { beforeKg, afterKg, deltaKg, basis: 'A1-A3, counted lines in scope' }, statements };
}
