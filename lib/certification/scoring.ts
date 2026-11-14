/**
 * Scoring engine (spec §5). Pure, no I/O.
 *
 * Four point states are kept apart and never added into one number:
 *   A substantiated – a deterministic rule passed (internal readiness, not an official award)
 *   B potential     – could still be achieved, subject to evidence and validation
 *   C declared      – claimed by a user, unverified
 *   D official      – from an official certification decision supplied as evidence
 *
 * Double counting is prevented at three levels: pathways in the same exclusive group count once
 * (the best one), a criterion never exceeds its maximum, and a category never exceeds its maximum.
 * Prerequisites never carry points. A credit whose maximum is not verified counts nothing.
 */
import type { AssessmentStatus, CertificationScheme, CriterionDef, CriterionResult, CriterionState, LevelDef, Pathway } from './types';

/**
 * Points of a set of pathways: within an exclusive group only the highest counts, groups and
 * ungrouped pathways add up, and the result is capped at `max`. Unknown pathway points count 0.
 */
export function pathwayPoints(selected: string[], pathways: Pathway[], max: number | null): number {
  if (max === null) return 0;
  const chosen = pathways.filter((p) => selected.includes(p.id));
  const best = new Map<string, number>();
  let free = 0;
  for (const p of chosen) {
    const pts = p.points ?? 0;
    if (p.exclusiveGroup) best.set(p.exclusiveGroup, Math.max(best.get(p.exclusiveGroup) ?? 0, pts));
    else free += pts;
  }
  const sum = free + [...best.values()].reduce((a, b) => a + b, 0);
  return Math.min(sum, max);
}

/** Highest achievable points of a credit given its pathways (respecting exclusivity), capped at the maximum. */
export function achievablePoints(c: CriterionDef): number | null {
  if (c.type === 'prerequisite' || c.maxPoints === null) return null;
  if (!c.pathways.length) return c.maxPoints;
  const all = pathwayPoints(c.pathways.map((p) => p.id), c.pathways, c.maxPoints);
  // A pathway list with unverified points must not lower the verified credit maximum.
  return c.pathways.some((p) => p.points === null) ? c.maxPoints : all;
}

const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max));

/** Statuses under which a credit can no longer gain points in this assessment. */
const CLOSED: AssessmentStatus[] = ['NOT_APPLICABLE', 'NOT_MET', 'OFFICIALLY_CONFIRMED'];

/**
 * Point states of one criterion. `ruleGrantedPoints` comes from an automated evaluator and is only
 * counted when its check passed (status AUTO_CHECK_PASSED).
 */
export function criterionPoints(
  c: CriterionDef,
  status: AssessmentStatus,
  state: CriterionState,
  ruleGrantedPoints: number | null
): CriterionResult['points'] {
  const explanation: string[] = [];
  if (c.type === 'prerequisite') {
    return {
      max: null,
      substantiated: 0,
      potential: 0,
      declared: 0,
      official: 0,
      unverifiedMax: false,
      explanation: ['Prerequisites are mandatory and carry no points.'],
    };
  }
  if (c.maxPoints === null) {
    return {
      max: null,
      substantiated: 0,
      potential: 0,
      declared: 0,
      official: 0,
      unverifiedMax: true,
      explanation: ['The maximum points of this credit could not be verified from an official source, so no points are counted for it.'],
    };
  }
  const max = c.maxPoints;
  const ceiling = achievablePoints(c) ?? max;
  // Pathways the team pursues limit what can be gained; without a selection every pathway is open.
  const pursued = state.selectedPathways.length ? pathwayPoints(state.selectedPathways, c.pathways, max) : ceiling;
  if (state.selectedPathways.length) explanation.push(`Selected pathways allow up to ${pursued} of ${max} points (pathways that cannot be combined count once).`);

  const official = status === 'OFFICIALLY_CONFIRMED' && state.officialPoints !== null ? clamp(state.officialPoints, max) : 0;
  if (official) explanation.push(`${official} points officially awarded (from the official decision recorded as evidence).`);

  const substantiated = status === 'AUTO_CHECK_PASSED' && ruleGrantedPoints !== null ? clamp(Math.min(ruleGrantedPoints, pursued), max) : 0;
  if (substantiated) explanation.push(`${substantiated} points substantiated by an automated check (internal readiness, not an official award).`);

  const declared = state.declaredPoints !== null ? clamp(Math.min(state.declaredPoints, pursued), max) : 0;
  if (state.declaredPoints !== null) {
    explanation.push(
      state.declaredPoints > declared
        ? `The team declared ${state.declaredPoints} points; ${declared} can count at most (criterion maximum and selected pathways). Declared points are not verified.`
        : `The team declared ${declared} points. Declared points are not verified.`
    );
  }

  const potential = CLOSED.includes(status) ? 0 : Math.max(0, pursued - substantiated);
  if (CLOSED.includes(status)) explanation.push(`No further points can be gained while the status is ${status.replace(/_/g, ' ').toLowerCase()}.`);
  else if (potential) explanation.push(`${potential} further points are potentially available, subject to evidence and validation.`);

  return { max, substantiated, potential, declared, official, unverifiedMax: false, explanation };
}

export type PointTotals = {
  substantiated: number;
  potential: number;
  declared: number;
  official: number;
  /** Sum of verified credit maximums (should equal the scheme total when the catalog is complete) */
  catalogMax: number;
  /** Credits counted as nothing because their maximum is not verified */
  unverifiedCredits: number;
  /** Per category, after capping */
  byCategory: { code: string; name: string; max: number | null; substantiated: number; potential: number; declared: number; official: number; capped: boolean }[];
};

/**
 * Sums criterion points per category, capping each state at the category maximum (when known),
 * then caps the totals at the scheme total. Each state is summed and capped on its own.
 */
export function totals(scheme: CertificationScheme, results: CriterionResult[]): PointTotals {
  const byCategory: PointTotals['byCategory'] = [];
  for (const cat of scheme.categories) {
    const rs = results.filter((r) => r.criterion.categoryCode === cat.code && r.criterion.type === 'credit');
    const sum = (k: 'substantiated' | 'potential' | 'declared' | 'official') => rs.reduce((a, r) => a + r.points[k], 0);
    const raw = { substantiated: sum('substantiated'), potential: sum('potential'), declared: sum('declared'), official: sum('official') };
    const cap = (n: number) => (cat.maxPoints === null ? n : Math.min(n, cat.maxPoints));
    const capped = cat.maxPoints !== null && Object.values(raw).some((v) => v > cat.maxPoints!);
    // Potential is what is left above the substantiated points within the category maximum.
    const substantiated = cap(raw.substantiated);
    const potential = cat.maxPoints === null ? raw.potential : Math.max(0, Math.min(raw.potential, cat.maxPoints - substantiated));
    byCategory.push({ code: cat.code, name: cat.name, max: cat.maxPoints, substantiated, potential, declared: cap(raw.declared), official: cap(raw.official), capped });
  }
  const total = (k: 'substantiated' | 'potential' | 'declared' | 'official') => byCategory.reduce((a, c) => a + c[k], 0);
  const ceiling = scheme.totalPoints ?? Number.POSITIVE_INFINITY;
  const substantiated = Math.min(total('substantiated'), ceiling);
  return {
    substantiated,
    potential: Math.max(0, Math.min(total('potential'), ceiling - substantiated)),
    declared: Math.min(total('declared'), ceiling),
    official: Math.min(total('official'), ceiling),
    catalogMax: results.filter((r) => r.criterion.type === 'credit').reduce((a, r) => a + (r.criterion.maxPoints ?? 0), 0),
    unverifiedCredits: results.filter((r) => r.points.unverifiedMax).length,
    byCategory,
  };
}

/** Prerequisite statuses that count as resolved for the forecast. Evidence alone is not enough. */
export const RESOLVED_PREREQUISITE: AssessmentStatus[] = ['AUTO_CHECK_PASSED', 'OFFICIALLY_CONFIRMED'];

export type Forecast = {
  target: LevelDef | null;
  substantiated: number;
  potential: number;
  declared: number;
  official: number;
  /** Points still needed on substantiated points alone */
  gap: number | null;
  /** Could the target range be reached if every potential point were achieved? */
  reachableWithPotential: boolean | null;
  /** Level the substantiated points fall in (points only) */
  substantiatedLevel: LevelDef | null;
  unresolvedPrerequisites: { code: string; name: string; status: AssessmentStatus }[];
  levelRequirements: { id: string; text: string; verified: boolean }[];
  outstandingEvidence: number;
  /** Plain statements the UI must show; never claims certification */
  statements: string[];
};

export function levelFor(levels: LevelDef[], points: number): LevelDef | null {
  return [...levels].reverse().find((l) => points >= l.minPoints) ?? null;
}

export function forecast(scheme: CertificationScheme, results: CriterionResult[], t: PointTotals, targetKey: string | null): Forecast {
  const target = scheme.levels.find((l) => l.key === targetKey) ?? null;
  const unresolved = results
    .filter((r) => r.criterion.type === 'prerequisite' && !RESOLVED_PREREQUISITE.includes(r.status))
    .map((r) => ({ code: r.criterion.code, name: r.criterion.name, status: r.status }));
  const levelReqs = target
    ? scheme.levelRequirements.filter((q) => q.level === target.key).map((q) => ({ id: q.id, text: q.text, verified: q.verification !== 'unverified' }))
    : [];
  const gap = target ? Math.max(0, target.minPoints - t.substantiated) : null;
  const reachable = target ? t.substantiated + t.potential >= target.minPoints : null;
  const statements: string[] = [];
  if (target) {
    if (gap === 0) statements.push(`The internally substantiated points reach the ${target.name} point range (${target.minPoints}+).`);
    else statements.push(`${gap} more substantiated points are needed for the ${target.name} point range (${target.minPoints}+).`);
    if (reachable === false) statements.push(`Even with every potential point the ${target.name} range would not be reached under the current assumptions.`);
  }
  if (unresolved.length) {
    statements.push(
      `${unresolved.length} mandatory prerequisite${unresolved.length === 1 ? ' is' : 's are'} not resolved, so reaching a point threshold would not establish certification eligibility.`
    );
  }
  if (levelReqs.length) statements.push(`${target!.name} also has additional requirements beyond points; see below.`);
  statements.push('This is an internal readiness assessment, not an official LEED certification or GBCI decision.');
  return {
    target,
    substantiated: t.substantiated,
    potential: t.potential,
    declared: t.declared,
    official: t.official,
    gap,
    reachableWithPotential: reachable,
    substantiatedLevel: levelFor(scheme.levels, t.substantiated),
    unresolvedPrerequisites: unresolved,
    levelRequirements: levelReqs,
    outstandingEvidence: results.reduce((a, r) => a + Math.max(0, r.evidenceCompleteness.required - r.evidenceCompleteness.provided), 0),
    statements,
  };
}
