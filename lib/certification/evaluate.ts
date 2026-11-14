/**
 * Evaluation engine (spec §6, §13). Pure, no I/O: takes a certification catalog, the project
 * data the evaluators need, the users' per-criterion state and the evidence, and returns one
 * structured result per criterion. The same inputs always give the same result.
 *
 * Status rules, in order:
 *   1 marked not applicable with a reason        → NOT_APPLICABLE
 *   2 official decision recorded                  → OFFICIALLY_CONFIRMED
 *   3 a reviewer marked it not met                → NOT_MET
 *   4 with an automated evaluator: any failed requirement → NOT_MET, any missing → MISSING_DATA,
 *     all passed → AUTO_CHECK_PASSED, otherwise (documents waiting for review) → EVIDENCE_SUBMITTED
 *     or NEEDS_EXPERT_REVIEW when a review was requested
 *   5 without an evaluator (documents only): accepted evidence for every documented requirement →
 *     NEEDS_EXPERT_REVIEW (internal review is not a LEED review); any evidence → EVIDENCE_SUBMITTED
 *     (or NEEDS_EXPERT_REVIEW when requested); a declaration without evidence → MISSING_DATA;
 *     nothing → NOT_ASSESSED.
 * A user declaration or a ticked checkbox never produces AUTO_CHECK_PASSED.
 */
import { criterionPoints } from './scoring';
import { evaluateMrc2, evaluateMrp2, type Mrp2Data, type ProposedDesign } from './rules/embodied-carbon';
import {
  emptyState,
  type AssessmentStatus,
  type CertificationScheme,
  type CriterionDef,
  type CriterionResult,
  type CriterionState,
  type EvaluatorResult,
  type EvidenceItem,
  type RequirementResult,
} from './types';

export type EvaluationInput = {
  scheme: CertificationScheme;
  states: Map<string, CriterionState>;
  evidence: EvidenceItem[];
  /** The design variant being assessed (null = none chosen yet) */
  design: ProposedDesign;
  /** The baseline variant for reduction pathways (null = none chosen) */
  baseline: ProposedDesign;
  /** Whether the plan shows all life-cycle stages (else A1–A3 only) */
  allStages: boolean;
  /** ISO date, for EPD validity */
  today: string;
};

const usable = (e: EvidenceItem) => e.verification !== 'rejected';

/** Outcome of a requirement that is shown by documents. */
function documentOutcome(requirementId: string, evidence: EvidenceItem[]): 'accepted' | 'submitted' | null {
  const ev = evidence.filter((e) => e.requirementId === requirementId && usable(e));
  if (ev.some((e) => e.verification === 'accepted')) return 'accepted';
  return ev.length ? 'submitted' : null;
}

function documentRequirements(c: CriterionDef, evidence: EvidenceItem[], state: CriterionState): RequirementResult[] {
  return c.requirements.map((r) => {
    if (r.id.endsWith('-pathway')) {
      return {
        id: r.id,
        label: r.label,
        mode: r.mode,
        outcome: state.selectedPathways.length ? 'pass' : 'missing',
        detail: state.selectedPathways.length ? `${state.selectedPathways.length} option(s) selected.` : 'Select the option(s) the project pursues.',
      } satisfies RequirementResult;
    }
    const o = documentOutcome(r.id, evidence);
    return {
      id: r.id,
      label: r.label,
      mode: r.mode,
      outcome: o === 'accepted' ? 'pass' : o === 'submitted' ? 'pending' : 'missing',
      detail: o === 'accepted' ? 'Evidence accepted by a reviewer.' : o === 'submitted' ? 'Evidence submitted; waiting for review.' : r.evidence ?? 'No evidence yet.',
      needsExpertReview: true,
    } satisfies RequirementResult;
  });
}

function runEvaluator(c: CriterionDef, input: EvaluationInput, state: CriterionState, evidence: EvidenceItem[]): EvaluatorResult | null {
  switch (c.evaluator) {
    case 'embodied_carbon_quantify':
      return evaluateMrp2(input.design, state.data as Mrp2Data, input.today);
    case 'embodied_carbon_reduce':
      return evaluateMrc2({
        baseline: input.baseline,
        proposed: input.design,
        allStages: input.allStages,
        pathwaySelected: state.selectedPathways.length > 0,
        evidenceFor: (id) => documentOutcome(id, evidence),
      });
    default:
      return null;
  }
}

function statusOf(
  c: CriterionDef,
  state: CriterionState,
  evidence: EvidenceItem[],
  requirements: RequirementResult[],
  hasEvaluator: boolean
): { status: AssessmentStatus; reason: string } {
  if (state.notApplicable && (state.notApplicableReason ?? '').trim()) return { status: 'NOT_APPLICABLE', reason: `Marked not applicable: ${state.notApplicableReason}` };
  const official = evidence.some((e) => e.evidenceType === 'official_decision' && e.verification === 'accepted');
  if (official || state.officialReference) return { status: 'OFFICIALLY_CONFIRMED', reason: 'An official certification decision was recorded as evidence.' };
  if (state.markedNotMet) return { status: 'NOT_MET', reason: 'A reviewer recorded that the requirement is not met.' };
  const out = (o: RequirementResult['outcome']) => requirements.filter((r) => r.outcome === o);
  if (hasEvaluator) {
    if (out('fail').length) return { status: 'NOT_MET', reason: out('fail')[0].detail };
    if (out('missing').length) return { status: 'MISSING_DATA', reason: `${out('missing').length} requirement(s) need data: ${out('missing').map((r) => r.label).slice(0, 2).join('; ')}.` };
    if (out('pending').length)
      return state.expertReviewRequested
        ? { status: 'NEEDS_EXPERT_REVIEW', reason: 'Expert review requested; submitted evidence is waiting for review.' }
        : { status: 'EVIDENCE_SUBMITTED', reason: 'Automated checks have data; submitted evidence is waiting for review.' };
    return { status: 'AUTO_CHECK_PASSED', reason: 'All implemented checks passed. Items listed under expert review still need confirmation.' };
  }
  const docs = requirements.filter((r) => !r.id.endsWith('-pathway'));
  const withEvidence = evidence.filter(usable);
  if (docs.length && docs.every((r) => r.outcome === 'pass'))
    return { status: 'NEEDS_EXPERT_REVIEW', reason: 'All evidence was accepted internally; a qualified LEED review is still needed. No automated rule exists for this criterion.' };
  if (withEvidence.length)
    return state.expertReviewRequested
      ? { status: 'NEEDS_EXPERT_REVIEW', reason: 'Expert review requested.' }
      : { status: 'EVIDENCE_SUBMITTED', reason: `${withEvidence.length} evidence item(s) submitted; not verified yet.` };
  if (state.declaredPoints !== null || (state.declaredNote ?? '').trim())
    return { status: 'MISSING_DATA', reason: 'The team declared this criterion as met, but no evidence supports it yet.' };
  if (state.expertReviewRequested) return { status: 'NEEDS_EXPERT_REVIEW', reason: 'Expert review requested.' };
  return { status: 'NOT_ASSESSED', reason: `No automated assessment exists for ${c.code}; it needs documents and a review.` };
}

export function evaluateCriterion(c: CriterionDef, input: EvaluationInput): CriterionResult {
  const state = input.states.get(c.code) ?? emptyState(c.code);
  const evidence = input.evidence.filter((e) => e.criterionCode === c.code);
  const evaluator = runEvaluator(c, input, state, evidence);
  const requirements = evaluator?.requirements ?? documentRequirements(c, evidence, state);
  const { status, reason } = statusOf(c, state, evidence, requirements, evaluator !== null);
  const points = criterionPoints(c, status, state, evaluator?.ruleGrantedPoints ?? null);
  const documented = requirements.filter((r) => r.mode !== 'automated' && !r.id.endsWith('-pathway'));
  return {
    criterion: c,
    status,
    statusReason: reason,
    requirements,
    evaluator,
    evidence,
    state,
    points,
    evidenceCompleteness: { required: documented.length, provided: documented.filter((r) => r.outcome === 'pass' || r.outcome === 'pending').length },
    missing: requirements.filter((r) => r.outcome === 'missing' || r.outcome === 'fail').map((r) => r.label),
  };
}

export function evaluateScheme(input: EvaluationInput): CriterionResult[] {
  return input.scheme.criteria.map((c) => evaluateCriterion(c, input));
}
