/**
 * Recommendation engine (spec §7). Deterministic: every action is derived from a criterion's
 * evaluation result, never invented by the LLM. The LLM may only explain these actions.
 */
import type { Hotspot } from './rules/embodied-carbon';
import type { CriterionResult } from './types';

export type ActionType =
  | 'upload_document'
  | 'provide_characteristic'
  | 'complete_assessment'
  | 'verify_epd'
  | 'replace_material'
  | 'investigate_scenario'
  | 'energy_analysis'
  | 'document_procedure'
  | 'expert_review'
  | 'select_pathway';

export type CertificationAction = {
  /** Stable key: action state is stored against it */
  key: string;
  type: ActionType;
  title: string;
  explanation: string;
  criterionCode: string;
  criterionName: string;
  requiredInputs: string[];
  expectedBenefit: string;
  /** Points the criterion could add, if supported; null when no point effect can be stated */
  pointsImpact: number | null;
  requiredEvidence: string | null;
  humanReview: boolean;
  /** In-app place to act; null when the action happens outside the app */
  link: { label: string; href: string } | null;
  source: { label: string; url: string } | null;
  /** 1 = highest */
  priority: number;
};

export type LinkContext = {
  projectId: number;
  /** Variant being assessed, for links into its tabs */
  designVariantId: number | null;
  certificationHref: string;
};

const ENERGY = /^EA/;

function variantLink(ctx: LinkContext, tab: string, label: string) {
  return ctx.designVariantId ? { label, href: `/projects/${ctx.projectId}/variants/${ctx.designVariantId}?tab=${tab}` } : { label: 'Choose the design variant', href: ctx.certificationHref };
}

/** Actions for one criterion result. */
export function actionsFor(r: CriterionResult, ctx: LinkContext): CertificationAction[] {
  const c = r.criterion;
  const source = c.sources[0] ?? null;
  const isPrereq = c.type === 'prerequisite';
  const pts = r.points.potential || null;
  const base = { criterionCode: c.code, criterionName: c.name, source, pointsImpact: isPrereq ? null : pts };
  const prio = isPrereq ? 1 : pts && pts >= 3 ? 2 : 3;
  const out: CertificationAction[] = [];
  if (['NOT_APPLICABLE', 'OFFICIALLY_CONFIRMED', 'AUTO_CHECK_PASSED'].includes(r.status)) {
    if (r.status === 'AUTO_CHECK_PASSED' && r.evaluator?.expertReview.length)
      out.push({
        ...base,
        key: `${c.code}:expert-review`,
        type: 'expert_review',
        title: `Have a LEED professional confirm ${c.code}`,
        explanation: r.evaluator.expertReview.join(' '),
        requiredInputs: ['The automated results and their sources'],
        expectedBenefit: isPrereq ? 'Resolves a mandatory prerequisite.' : 'Confirms the substantiated points.',
        requiredEvidence: 'Reviewer confirmation',
        humanReview: true,
        link: { label: 'Open criterion', href: `${ctx.certificationHref}#${c.code}` },
        priority: prio,
      });
    return out;
  }

  if (c.evaluator === 'embodied_carbon_quantify' || c.evaluator === 'embodied_carbon_reduce') {
    for (const q of r.requirements.filter((x) => x.outcome === 'missing' || x.outcome === 'fail')) {
      const k = `${c.code}:${q.id}`;
      const common = { ...base, key: k, explanation: q.detail, priority: prio, humanReview: !!q.needsExpertReview };
      if (q.id === 'MRp2-gwp' || q.id === 'MRp2-categories' || q.id === 'MRp2-units' || q.id === 'MRc2-proposed')
        out.push({ ...common, type: 'verify_epd', title: 'Match or confirm EPDs for the uncounted materials', requiredInputs: ['An EPD with A1–A3 values per material'], expectedBenefit: 'Completes the embodied-carbon inventory, which the prerequisite requires.', requiredEvidence: 'Matched EPDs (product-specific where possible)', link: variantLink(ctx, 'completeness', 'Open missing data') });
      else if (q.id === 'MRp2-quantities')
        out.push({ ...common, type: 'provide_characteristic', title: 'Supply the missing quantities', requiredInputs: ['Quantities for the listed lines'], expectedBenefit: 'Needed before GWP can be calculated.', requiredEvidence: null, link: variantLink(ctx, 'completeness', 'Open missing data') });
      else if (q.id === 'MRp2-scope')
        out.push({ ...common, type: 'provide_characteristic', title: 'Confirm the embodied-carbon scope (structure, enclosure, hardscape)', requiredInputs: ['Scope confirmation', 'Hardscape and ancillary structures: none / included'], expectedBenefit: 'Shows the inventory covers the whole LEED project boundary.', requiredEvidence: 'Scope statement', link: { label: 'Answer on the criterion', href: `${ctx.certificationHref}#${c.code}` } });
      else if (q.id === 'MRp2-strategies')
        out.push({ ...common, type: 'document_procedure', title: 'Describe reduction strategies for the top three hotspots', requiredInputs: ['A short narrative per hotspot'], expectedBenefit: 'Completes the prerequisite narrative and prepares MRc2.', requiredEvidence: 'Strategy narrative', link: { label: 'Write strategies', href: `${ctx.certificationHref}#${c.code}` } });
      else if (q.id === 'MRc2-baseline' || q.id === 'MRc2-reduction')
        out.push({ ...common, type: 'investigate_scenario', title: q.id === 'MRc2-baseline' ? 'Choose a baseline variant' : 'Make the baseline and proposed comparison complete', requiredInputs: ['A baseline variant and a proposed variant with complete data'], expectedBenefit: 'Enables the reduction comparison used by the whole-building LCA pathway.', requiredEvidence: null, link: { label: 'Set scenarios', href: `${ctx.certificationHref}#scenarios` } });
      else if (q.id === 'MRc2-pathway')
        out.push({ ...common, type: 'select_pathway', title: 'Choose the MRc2 pathway', requiredInputs: ['Pathway'], expectedBenefit: 'Determines which data and evidence are needed.', requiredEvidence: null, link: { label: 'Choose pathway', href: `${ctx.certificationHref}#${c.code}` } });
      else
        out.push({ ...common, type: 'upload_document', title: `Upload: ${q.label}`, requiredInputs: [q.label], expectedBenefit: 'Supplies evidence the app cannot produce itself.', requiredEvidence: q.label, link: { label: 'Upload evidence', href: `${ctx.certificationHref}#${c.code}` } });
    }
    const hotspots = (r.evaluator?.facts.hotspots as Hotspot[] | undefined) ?? [];
    if (c.evaluator === 'embodied_carbon_quantify' && hotspots.length)
      out.push({
        ...base,
        key: `${c.code}:optimize`,
        type: 'replace_material',
        title: `Look for lower-carbon alternatives to ${hotspots[0].label.toLowerCase()}`,
        explanation: `${hotspots[0].label} causes ${hotspots[0].sharePct.toFixed(0)}% of the counted A1–A3 carbon in scope. The optimizer proposes technically equivalent swaps with valid EPDs.`,
        requiredInputs: ['Reduction target'],
        expectedBenefit: 'Lower embodied carbon; can support MRc2 (Reduce Embodied Carbon).',
        pointsImpact: null,
        requiredEvidence: 'EPDs of the replacement products',
        humanReview: true,
        link: variantLink(ctx, 'optimize', 'Open the optimizer'),
        priority: 3,
      });
    return out;
  }

  // Documents-only criteria.
  if (c.pathways.length > 1 && !r.state.selectedPathways.length)
    out.push({ ...base, key: `${c.code}:pathway`, type: 'select_pathway', title: `Choose the ${c.code} option(s) to pursue`, explanation: 'The options determine which documents are needed and how many points are possible.', requiredInputs: ['Options'], expectedBenefit: 'Focuses the evidence on what the project actually pursues.', requiredEvidence: null, humanReview: false, link: { label: 'Choose options', href: `${ctx.certificationHref}#${c.code}` }, priority: prio });
  for (const q of r.requirements.filter((x) => x.outcome === 'missing' && !x.id.endsWith('-pathway') && !x.id.endsWith('-review')))
    out.push({
      ...base,
      key: `${c.code}:${q.id}`,
      type: ENERGY.test(c.code) && /energy|simulation|efficien/i.test(c.name) ? 'energy_analysis' : 'upload_document',
      title: `${c.code}: upload ${isPrereq ? 'prerequisite' : 'credit'} documentation`,
      explanation: `CarbonArchitect cannot assess ${c.name} from the model; it needs project documents. ${c.summary}`,
      requiredInputs: [q.label],
      expectedBenefit: isPrereq ? 'Moves a mandatory prerequisite towards resolution.' : `Supports up to ${r.points.potential} potential points.`,
      requiredEvidence: q.label,
      humanReview: true,
      link: { label: 'Upload evidence', href: `${ctx.certificationHref}#${c.code}` },
      priority: prio,
    });
  if (r.status === 'EVIDENCE_SUBMITTED' || r.status === 'MISSING_DATA')
    out.push({ ...base, key: `${c.code}:review`, type: 'expert_review', title: `Request expert review of ${c.code}`, explanation: 'Submitted documents are not verified until a qualified person reviews them.', requiredInputs: ['Submitted evidence'], expectedBenefit: 'Moves the criterion towards confirmation.', requiredEvidence: null, humanReview: true, link: { label: 'Open criterion', href: `${ctx.certificationHref}#${c.code}` }, priority: prio + 1 });
  return out;
}

/** All actions, highest priority first, then by points impact. */
export function allActions(results: CriterionResult[], ctx: LinkContext): CertificationAction[] {
  return results
    .flatMap((r) => actionsFor(r, ctx))
    .sort((a, b) => a.priority - b.priority || (b.pointsImpact ?? 0) - (a.pointsImpact ?? 0) || a.key.localeCompare(b.key));
}
