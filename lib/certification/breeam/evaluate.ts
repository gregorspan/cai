/**
 * BREEAM Materials evaluator (pure). Separate from the LEED evaluator: it never awards credits
 * and never computes a weighted score. For each issue it returns three independent dimensions
 * (spec §5.2): data completeness (checks with dimension "data"), evidence sufficiency (evidence
 * slots and reviews) and rule determination (always RULE_NOT_VERIFIED in this catalog).
 *
 * All GWP numbers come from the existing engine result; nothing is recalculated here.
 */
import { lineMassKg, type LineResult, type Stage, type VariantResult } from '@/lib/calc/engine';
import { ELEMENT_TIERS, elementTier } from '@/lib/report/model';
import { BREEAM_CATALOG_VERSION, BREEAM_DISCLAIMER, ISSUES, SOURCES } from './catalog';
import { buildInventory, mat02Research, type EpdClassification, type EpdMeta } from './mat02';
import type {
  BreeamAction,
  BreeamContext,
  BreeamEvidence,
  BreeamStatus,
  Check,
  DesignStage,
  EfficiencyPhase,
  EvidenceCounts,
  EvidenceSlot,
  ImpactType,
  IssueDef,
  IssueEvaluation,
  TargetRating,
} from './types';
import { EFFICIENCY_PHASES } from './types';

export type IssueState = {
  notApplicable: boolean;
  notApplicableReason: string | null;
  expertReviewRequested: boolean;
  data: Record<string, unknown>;
};

export type DesignInput = { variantId: number; variantName: string; result: VariantResult } | null;

export type BreeamInput = {
  projectId: number;
  context: BreeamContext;
  targetRating: TargetRating | null;
  states: Map<string, IssueState>;
  evidence: BreeamEvidence[];
  design: DesignInput;
  /** Comparison variant for Mat 05 (option appraisal); never a BREEAM benchmark */
  baseline: DesignInput;
  epdMeta: Map<number, EpdMeta>;
  /** Ready variants of the project (option appraisal) */
  variantCount: number;
  /** The plan limits stages to A1–A3 */
  allStages: boolean;
  today: string;
};

export type BreeamOverview = {
  catalogVersion: string;
  disclaimer: string;
  context: BreeamContext;
  targetRating: TargetRating | null;
  targetStatement: string[];
  design: { variantId: number; variantName: string } | null;
  issues: IssueEvaluation[];
  actions: BreeamAction[];
  weightedScore: WeightedScoreResult;
  totals: { ready: number; missing: number; needsReview: number; notApplicable: number };
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const bool = (v: unknown) => v === true;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []) as Record<string, unknown>[];

const emptyState = (): IssueState => ({ notApplicable: false, notApplicableReason: null, expertReviewRequested: false, data: {} });

export function slotsFor(issue: IssueDef, stage: DesignStage | null): EvidenceSlot[] {
  return issue.evidence.filter((s) => !s.stages || (stage ? s.stages.includes(stage) : s.stages.length === 3));
}

function evidenceOf(issue: IssueDef, ev: BreeamEvidence[], stage: DesignStage | null, na: boolean) {
  const mine = ev.filter((e) => e.issueCode === issue.code && e.verification !== 'rejected');
  const slots = slotsFor(issue, stage).map((s) => {
    const items = mine.filter((e) => e.slotId === s.id);
    const state: 'accepted' | 'pending' | 'missing' | 'na' = na ? 'na' : items.some((e) => e.verification === 'accepted') ? 'accepted' : items.length ? 'pending' : 'missing';
    return { slot: s, items, state };
  });
  const counts: EvidenceCounts = {
    ready: slots.filter((s) => s.state === 'accepted').length,
    missing: slots.filter((s) => s.state === 'missing').length,
    needsReview: slots.filter((s) => s.state === 'pending').length,
    notApplicable: slots.filter((s) => s.state === 'na').length,
  };
  return { slots, counts, any: mine.length > 0 };
}

function evidenceReadiness(na: boolean, counts: EvidenceCounts, any: boolean, reviewer: string | null): BreeamStatus {
  if (na) return 'NOT_APPLICABLE';
  if (!any) return 'MISSING_DATA';
  if (counts.missing > 0) return 'PARTIAL_DATA';
  if (counts.needsReview > 0) return 'EVIDENCE_SUBMITTED';
  // Accepted by a team owner is not a qualified BREEAM review unless a reviewer is named.
  return reviewer ? 'ASSESSED_BY_QUALIFIED_REVIEWER' : 'REVIEW_REQUIRED';
}

export function dataReadiness(na: boolean, checks: Check[]): BreeamStatus {
  if (na) return 'NOT_APPLICABLE';
  const d = checks.filter((c) => c.dimension === 'data' && c.outcome !== 'not_applicable');
  if (!d.length) return 'NOT_ASSESSED';
  if (d.some((c) => c.outcome === 'failed')) return 'ADVISORY_CHECK_FAILED';
  if (d.every((c) => c.outcome === 'missing')) return 'MISSING_DATA';
  if (d.every((c) => c.outcome === 'available')) return 'ADVISORY_CHECK_PASSED';
  if (d.every((c) => c.outcome === 'available' || c.outcome === 'review')) return 'REVIEW_REQUIRED';
  return 'PARTIAL_DATA';
}

type ActionSpec = Omit<BreeamAction, 'key' | 'issueCode'> & { id: string };

class Builder {
  checks: Check[] = [];
  actions: BreeamAction[] = [];
  missing: string[] = [];
  constructor(private issue: IssueDef) {}
  check(c: Check, action?: ActionSpec, missingInput?: string) {
    this.checks.push(c);
    if (c.outcome !== 'available' && c.outcome !== 'not_applicable') {
      if (missingInput) this.missing.push(missingInput);
      if (action) {
        const { id, ...rest } = action;
        this.actions.push({ key: `${this.issue.key}:${id}`, issueCode: this.issue.code, ...rest });
      }
    }
  }
}

const a = (id: string, title: string, detail: string, impact: ImpactType, priority: number, owner: BreeamAction['owner'], basis: BreeamAction['basis'], link: BreeamAction['link'] = null): ActionSpec => ({
  id,
  title,
  detail,
  impact,
  priority,
  owner,
  basis,
  link,
});

const fmtT = (kg: number) => `${(kg / 1000).toLocaleString('en', { maximumFractionDigits: 1 })} t CO₂e`;

// ---------------------------------------------------------------------------
// Mat 01: module coverage
// ---------------------------------------------------------------------------

export const MAT01_MODULES: { key: string; label: string; stages: Stage[]; required: boolean }[] = [
  { key: 'A1-A3', label: 'A1–A3', stages: ['A1-A3'], required: true },
  { key: 'A4', label: 'A4', stages: ['A4'], required: true },
  { key: 'A5', label: 'A5', stages: ['A5'], required: true },
  { key: 'B1-B5', label: 'B1–B5', stages: ['B1', 'B2', 'B3', 'B4', 'B5'], required: true },
  { key: 'C1-C4', label: 'C1–C4', stages: ['C1', 'C2', 'C3', 'C4'], required: true },
  { key: 'D', label: 'D (separate)', stages: ['D'], required: false },
];

export type CoverageCell = { declared: number; lines: number; state: 'full' | 'partial' | 'none' | 'empty' };

const declares = (l: LineResult, stages: Stage[]) => l.declaredStages.some((s) => stages.includes(s));

export function coverageMatrix(result: VariantResult) {
  const counted = result.lines.filter((l) => l.included);
  const rows = ELEMENT_TIERS.map((t) => {
    const lines = counted.filter((l) => elementTier(l.elementType) === t.key);
    const cells = Object.fromEntries(
      MAT01_MODULES.map((m) => {
        const n = lines.filter((l) => declares(l, m.stages)).length;
        const cell: CoverageCell = { declared: n, lines: lines.length, state: !lines.length ? 'empty' : n === lines.length ? 'full' : n ? 'partial' : 'none' };
        return [m.key, cell];
      })
    ) as Record<string, CoverageCell>;
    return { tier: t.key, label: t.label, lines: lines.length, cells };
  }).filter((r) => r.lines > 0);
  const modules = MAT01_MODULES.map((m) => {
    const n = counted.filter((l) => declares(l, m.stages)).length;
    return { ...m, declared: n, lines: counted.length, state: (!counted.length ? 'empty' : n === counted.length ? 'full' : n ? 'partial' : 'none') as CoverageCell['state'] };
  });
  return { rows, modules };
}

function evalMat01(issue: IssueDef, inp: BreeamInput, st: IssueState, b: Builder, ev: ReturnType<typeof evidenceOf>) {
  const d = st.data;
  const ctx = inp.context;
  const r = inp.design?.result ?? null;
  const facts: Record<string, unknown> = {};
  const variantLink = inp.design ? { label: 'Open the design variant', href: `/projects/${inp.projectId}/variants/${inp.design.variantId}` } : { label: 'Open the project', href: `/projects/${inp.projectId}` };

  b.check(
    { id: 'design', label: 'Calculated design variant', dimension: 'data', outcome: r ? 'available' : 'missing', detail: r ? `${inp.design!.variantName}: ${r.coverage.linesIncluded} of ${r.coverage.linesTotal} lines counted.` : 'No calculated variant is selected. Add one on the project page and pick it here.' },
    a('design', 'Calculate a design variant', 'Import the IFC or bill of quantities and match EPDs so the LCA data exists.', 'DATA_COMPLETENESS', 1, 'design team', 'good_practice', { label: 'Open the project', href: `/projects/${inp.projectId}` }),
    'calculated_design_variant'
  );
  if (!r) return facts;

  // Scope
  const excl = r.excluded.length;
  const scopeConfirmed = bool(d.scopeConfirmed);
  b.check(
    {
      id: 'scope',
      label: 'Building scope completeness',
      dimension: 'data',
      outcome: excl === 0 && scopeConfirmed ? 'available' : r.coverage.linesIncluded ? 'partial' : 'missing',
      detail: `${r.coverage.pctIncluded.toFixed(0)}% of lines counted, ${excl} excluded. ${scopeConfirmed ? 'The team confirmed the model covers the whole building scope.' : 'The app does not infer that the IFC/BOQ covers the whole building; confirm the scope.'}`,
    },
    a('scope', 'Resolve excluded lines and confirm the building scope', `${excl} line(s) are not counted (no EPD, failed conversion or rejected). An incomplete model is not a whole-building LCA.`, 'DATA_COMPLETENESS', 1, 'LCA practitioner', 'research_reference', { label: 'Missing data tab', href: `/projects/${inp.projectId}/variants/${inp.design!.variantId}?tab=completeness` }),
    'building_scope_confirmation'
  );

  // Modules
  const cov = coverageMatrix(r);
  facts.coverage = cov;
  const req = cov.modules.filter((m) => m.required);
  const full = req.filter((m) => m.state === 'full').length;
  const none = req.filter((m) => m.state === 'none' || m.state === 'empty');
  b.check(
    {
      id: 'modules',
      label: 'Life-cycle modules A1–A5, B1–B5, C1–C4',
      dimension: 'data',
      outcome: full === req.length ? 'available' : full === 0 && none.length === req.length ? 'missing' : 'partial',
      detail: `${full} of ${req.length} module groups declared by every counted line.${none.length ? ` Not declared at all: ${none.map((m) => m.label).join(', ')}.` : ''}${!inp.allStages ? ' Your plan shows A1–A3 only, so other modules appear as missing here.' : ''} Missing values are unknown, not zero.`,
    },
    a('modules', 'Obtain A4, A5, B and C module data', `Collect transport (A4), construction-site (A5), replacement/service-life (B1–B5) and end-of-life (C1–C4) data${none.length ? `, starting with ${none.map((m) => m.label).join(', ')}` : ''}. Prefer EPDs that declare these modules or document scenario assumptions in the LCA tool.`, 'DATA_COMPLETENESS', 1, 'LCA practitioner', 'research_reference', variantLink),
    'lifecycle_modules_A4_A5_B_C'
  );
  b.check({ id: 'double-count', label: 'No double counting of A1–A3', dimension: 'data', outcome: 'available', detail: 'The engine stores A1–A3 as one aggregated module; separate A1, A2, A3 values are never added to it. Module D is reported separately and never subtracted.' });
  const convFail = r.lines.filter((l) => l.epd && !l.conversion.ok);
  b.check(
    { id: 'conversions', label: 'Unit conversions traceable', dimension: 'data', outcome: convFail.length ? 'partial' : 'available', detail: convFail.length ? `${convFail.length} line(s) cannot be converted to the EPD declared unit (e.g. kg EPD, m³ quantity, no verified density) and are not counted.` : 'Every matched line converts to its EPD declared unit with a documented factor.' },
    a('conversions', 'Supply verified densities or matching units', 'Blocked conversions are never guessed. Add a sourced density or thickness, or choose an EPD with the same declared unit.', 'DATA_COMPLETENESS', 2, 'LCA practitioner', 'good_practice', variantLink),
    'verified_unit_conversions'
  );

  // GIA
  const gia = ctx.giaM2 != null && ctx.giaM2 > 0 ? ctx.giaM2 : null;
  const giaOk = gia !== null && !!ctx.giaSource;
  const aToC = r.totals['A-C_declared'];
  b.check(
    { id: 'gia', label: 'Gross internal area (GIA) for normalisation', dimension: 'data', outcome: giaOk ? 'available' : gia !== null ? 'review' : 'missing', detail: giaOk ? `GIA ${gia!.toLocaleString('en')} m² (${ctx.giaSource}).` : gia !== null ? 'GIA entered without a source; record where it comes from.' : 'No GIA: kg CO₂e/m² GIA is not calculated. The project GFA is a different measure and is not used.' },
    a('gia', 'Confirm the GIA and its source', 'Enter the gross internal area with the drawing or measurement it comes from. Net or usable area cannot be used instead.', 'DATA_COMPLETENESS', 2, 'architect', 'research_reference'),
    'gia_m2_with_source'
  );
  facts.totals = {
    a1a3Kg: r.totals['A1-A3'],
    aToCKg: aToC,
    dKg: r.totals.D,
    perGiaA1a3: giaOk ? r.totals['A1-A3'] / gia! : null,
    perGiaAToC: giaOk ? aToC / gia! : null,
    normalisationBlocked: giaOk ? null : 'GIA not confirmed',
  };

  // Stage
  b.check(
    { id: 'stage', label: 'Project stage of this LCA', dimension: 'data', outcome: ctx.stage ? 'available' : 'missing', detail: ctx.stage ? (ctx.stage === 'POST_CONSTRUCTION' ? 'Post-construction: an LCA on as-built quantities and installed products is needed; design-stage results are not final.' : 'Design stage: results are provisional until the post-construction LCA.') : 'Set the stage (early design, technical design, post-construction).' },
    a('stage', 'Set the project stage', 'Requirements and evidence differ between early design, technical design and post-construction.', 'DATA_COMPLETENESS', 2, 'design team', 'research_reference'),
    'project_stage'
  );

  // Assumptions
  const as = obj(d.assumptions);
  const asKeys = [
    ['a4', 'transport (A4)'],
    ['a5', 'construction (A5)'],
    ['b4', 'service lives / replacements (B4)'],
    ['c', 'end of life (C1–C4)'],
  ] as const;
  const missingAs = asKeys.filter(([k]) => !str(as[k]));
  b.check(
    { id: 'assumptions', label: 'Scenario assumptions documented', dimension: 'data', outcome: !missingAs.length ? 'available' : missingAs.length === asKeys.length ? 'missing' : 'partial', detail: missingAs.length ? `Not documented: ${missingAs.map(([, l]) => l).join(', ')}.` : 'All four scenario assumptions are documented.' },
    a('assumptions', 'Document scenario assumptions', `Write down the source of the ${missingAs.map(([, l]) => l).join(', ')} assumptions and upload the supporting document.`, 'EVIDENCE_STRENGTH', 2, 'LCA practitioner', 'research_reference'),
    'scenario_assumptions'
  );

  // Tool and indicators
  const tool = str(d.lcaTool);
  b.check(
    { id: 'tool', label: 'LCA tool and version', dimension: 'data', outcome: tool ? 'review' : 'missing', detail: tool ? `${tool}${str(d.lcaToolVersion) ? ` ${str(d.lcaToolVersion)}` : ''}. Whether this tool is approved for BREEAM v7.1 is not verified here; an assessor has to confirm.` : 'The Knowledge Base expects LCA results exported from approved LCA software. CarbonArchitect is not an approved BREEAM LCA tool.' },
    a('tool', 'Run the LCA in an approved tool and record it', 'Record the LCA software and version and upload its results export. Approval of the tool must be confirmed by the assessor.', 'EVIDENCE_STRENGTH', 2, 'LCA practitioner', 'research_reference'),
    'approved_lca_tool'
  );
  b.check(
    { id: 'indicators', label: 'Indicators besides GWP', dimension: 'data', outcome: bool(d.otherIndicatorsReported) ? 'review' : 'missing', detail: bool(d.otherIndicatorsReported) ? 'The team reports other core indicators from its LCA tool (not checked by the app).' : 'This app calculates GWP only. GWP alone is not a full LCA.' },
    a('indicators', 'Report the other core indicators', 'Export the remaining EN 15978 core indicators from the LCA tool where the method requires them.', 'DATA_COMPLETENESS', 3, 'LCA practitioner', 'research_reference'),
    'additional_lca_indicators'
  );
  b.check(
    { id: 'options', label: 'Option appraisal', dimension: 'data', outcome: inp.variantCount >= 2 ? 'available' : 'missing', detail: inp.variantCount >= 2 ? `${inp.variantCount} calculated variants can document the option appraisal.` : 'Only one calculated variant: no options compared yet.' },
    a('options', 'Compare design options', 'Add an alternative variant (e.g. other structure or materials) to document the option appraisal.', 'LOWER_GWP', 2, 'design team', 'research_reference', { label: 'Open the project', href: `/projects/${inp.projectId}` }),
    'option_appraisal'
  );
  b.check({ id: 'benchmark', label: 'Embodied-carbon benchmark comparison', dimension: 'data', outcome: 'review', detail: 'No BREEAM-recognised benchmark is stored in the app and none is invented. A baseline variant is not a BREEAM benchmark.' }, a('benchmark', 'Obtain the applicable benchmark', 'Ask the assessor which benchmark applies to this building type and country, and its source.', 'POSSIBLE_CREDIT_PATH', 3, 'BREEAM assessor', 'research_reference'), 'recognised_benchmark');

  facts.hotspots = [...r.lines]
    .filter((l) => l.included && (l.aToC ?? l.a1a3 ?? 0) > 0)
    .sort((x, y) => (y.aToC ?? y.a1a3 ?? 0) - (x.aToC ?? x.a1a3 ?? 0))
    .slice(0, 8)
    .map((l) => ({ lineItemId: l.lineItemId, description: l.description, material: l.materialText, a1a3Kg: l.a1a3, aToCKg: l.aToC, share: r.totals['A-C_declared'] ? (l.aToC ?? 0) / r.totals['A-C_declared'] : null, epd: l.epd ? { productName: l.epd.productName, documentCode: l.epd.documentCode ?? null, sourceUrl: l.epd.sourceUrl ?? null } : null }));
  facts.summary = `${fmtT(r.totals['A1-A3'])} A1–A3, ${fmtT(aToC)} declared A–C, module D ${fmtT(r.totals.D)} reported separately.`;
  void ev;
  return facts;
}

// ---------------------------------------------------------------------------
// Mat 02
// ---------------------------------------------------------------------------

function evalMat02(issue: IssueDef, inp: BreeamInput, st: IssueState, b: Builder) {
  const classes = obj(st.data.classifications) as Record<string, EpdClassification>;
  const inv = buildInventory(inp.design?.result ?? null, inp.epdMeta, classes, inp.context.specificationDate, inp.today);
  const p = inv.products;
  const epdLink = { label: 'EPD knowledge base', href: '/epds' };
  b.check(
    { id: 'products', label: 'Specified products with an EPD', dimension: 'data', outcome: p.length ? 'available' : 'missing', detail: p.length ? `${p.length} distinct product EPD(s) on counted lines.` : 'No counted product has an EPD.' },
    a('products', 'Link EPDs to the specified products', 'Match bill-of-quantities lines to EPDs on the variant’s Materials tab.', 'DATA_COMPLETENESS', 1, 'design team', 'good_practice', inp.design ? { label: 'Materials tab', href: `/projects/${inp.projectId}/variants/${inp.design.variantId}` } : null),
    'product_epd_links'
  );
  if (!inp.design) return { inventory: inv, categories: [] };
  b.check(
    { id: 'no-epd', label: 'Counted lines without an EPD', dimension: 'data', outcome: inv.withoutEpd.length ? 'partial' : 'available', detail: inv.withoutEpd.length ? `${inv.withoutEpd.length} line(s) have no EPD.` : 'Every counted line has an EPD.' },
    a('no-epd', 'Request manufacturer-specific EPDs', `${inv.withoutEpd.slice(0, 3).map((x) => x.materialText).join(', ')}${inv.withoutEpd.length > 3 ? '…' : ''}: ask the suppliers for a product-specific EPD.`, 'POSSIBLE_CREDIT_PATH', 2, 'procurement', 'research_reference', epdLink)
  );
  const classified = p.filter((x) => x.kind && x.category).length;
  b.check(
    { id: 'classification', label: 'EPD kind and material category', dimension: 'data', outcome: !p.length ? 'missing' : classified === p.length ? (p.every((x) => x.reviewed) ? 'available' : 'review') : classified ? 'partial' : 'missing', detail: `${classified} of ${p.length} products classified (generic / manufacturer average / product-specific, and a material category); ${p.filter((x) => x.reviewed).length} reviewed.` },
    a('classification', 'Classify each EPD and its material category', 'Read each declaration and record whether it is product-specific, a manufacturer average or generic, and the dominant material by volume for composite products.', 'EVIDENCE_STRENGTH', 2, 'LCA practitioner', 'research_reference'),
    'verified_epd_type'
  );
  if (p.length && classified < p.length) b.missing.push('material_classification');
  const expired = p.filter((x) => x.validityAtSpecification === 'expired');
  const unknown = p.filter((x) => x.validityAtSpecification === 'unknown');
  b.check(
    {
      id: 'validity',
      label: 'Valid at the specification date',
      dimension: 'data',
      outcome: !inp.context.specificationDate ? 'missing' : expired.length || unknown.length ? 'partial' : p.length ? 'available' : 'missing',
      detail: !inp.context.specificationDate ? 'Set the specification date: validity is judged at specification, not today.' : `${expired.length} expired and ${unknown.length} with unknown validity at ${inp.context.specificationDate}.`,
    },
    a('validity', expired.length ? 'Replace or re-verify expired declarations' : 'Set the specification date', expired.length ? `${expired.map((x) => x.productName).slice(0, 3).join(', ')}: ask for the current EPD version.` : 'Record when the products were specified.', 'EVIDENCE_STRENGTH', 2, 'procurement', 'research_reference', epdLink),
    'specification_date'
  );
  const noOp = p.filter((x) => !x.programmeOperator || !x.documentCode);
  b.check(
    { id: 'operator', label: 'Programme operator and EPD number', dimension: 'data', outcome: noOp.length ? 'partial' : p.length ? 'available' : 'missing', detail: noOp.length ? `${noOp.length} product(s) without programme operator or registration number.` : 'All declarations name their operator and number.' },
    a('operator', 'Verify the source of unverified declarations', 'Record the programme operator and registration number from the EPD document.', 'EVIDENCE_STRENGTH', 3, 'LCA practitioner', 'research_reference', epdLink)
  );
  b.check(
    { id: 'duplicates', label: 'Duplicate declarations', dimension: 'data', outcome: inv.duplicates.length ? 'review' : 'available', detail: inv.duplicates.length ? `${inv.duplicates.length} EPD number(s) appear on more than one record.` : 'No duplicate EPD numbers. Lines sharing one EPD count as one product.' },
    a('duplicates', 'Resolve duplicate EPD records', 'Keep one record per declaration so no product is counted twice.', 'EVIDENCE_STRENGTH', 3, 'LCA practitioner', 'good_practice', epdLink)
  );
  if (inp.context.stage === 'POST_CONSTRUCTION') {
    const notInst = p.filter((x) => !x.installed);
    b.check(
      { id: 'installed', label: 'Installation confirmed (post-construction)', dimension: 'data', outcome: notInst.length ? (notInst.length === p.length ? 'missing' : 'partial') : 'available', detail: `${p.length - notInst.length} of ${p.length} products confirmed as purchased/installed.` },
      a('installed', 'Collect purchase or installation records', 'Upload invoices, delivery tickets or installation confirmations for the specified products.', 'EVIDENCE_STRENGTH', 1, 'contractor', 'research_reference'),
      'installation_confirmation'
    );
  }
  const categories = [...new Set(p.map((x) => x.category?.toLowerCase()).filter(Boolean))];
  const facts: Record<string, unknown> = { inventory: inv, categories, guidance: 'A low GWP factor and Mat 02 eligibility are different things. Different EPD kinds are not treated as equal.' };
  if (inp.context.researchMode) facts.research = mat02Research(inv);
  return facts;
}

// ---------------------------------------------------------------------------
// Mat 03
// ---------------------------------------------------------------------------

export const TIMBER_RE = /\b(timber|wood|wooden|clt|glulam|glt|lvl|plywood|osb|lumber|softwood|hardwood|spruce|pine|larch|oak|beech|les|lesen|lesena|smreka|bor|hrast|bukev|vezan|iverna|mdf|chipboard|particleboard)\b/i;

export function timberLines(result: VariantResult | null) {
  if (!result) return [];
  const hits: { lineItemId: number; text: string }[] = [];
  for (const l of result.lines) {
    const texts = [l.materialText, l.description, l.epd?.productName ?? '', ...(l.layers ?? []).flatMap((x) => [x.materialText, x.epd?.productName ?? ''])];
    const t = texts.find((x) => TIMBER_RE.test(x));
    if (t) hits.push({ lineItemId: l.lineItemId, text: t });
  }
  return hits;
}

function evalMat03(issue: IssueDef, inp: BreeamInput, st: IssueState, b: Builder, ev: ReturnType<typeof evidenceOf>) {
  const d = st.data;
  const timber = timberLines(inp.design?.result ?? null);
  const declared = str(d.timberPresent) as 'yes' | 'no' | null;
  const timberSlot = ev.slots.find((s) => s.slot.id === 'timber-legality');
  const hasTimber = timber.length > 0 || declared === 'yes';
  const scopeComplete = (inp.design?.result.excluded.length ?? 1) === 0;
  let attention: 'high' | 'medium' | 'low' = 'low';
  if (hasTimber) {
    const proof = timberSlot?.state ?? 'missing';
    attention = proof === 'missing' ? 'high' : 'medium';
    b.check(
      {
        id: 'timber',
        label: 'Legally harvested and traded timber',
        dimension: 'data',
        outcome: proof === 'missing' ? 'missing' : 'review',
        detail: `${timber.length ? `${timber.length} line(s) look like timber (e.g. “${timber[0].text}”).` : 'The team declared timber in the project.'} ${proof === 'missing' ? 'No legality proof uploaded: the prerequisite is not met on current evidence.' : 'Proof uploaded; an assessor must confirm it.'}`,
      },
      a('timber', 'Obtain legal timber proof', 'Collect supplier declarations and chain-of-custody documents for every timber product. An EPD does not prove legal sourcing.', 'POSSIBLE_CREDIT_PATH', 1, 'procurement', 'research_reference'),
      'timber_legality_proof'
    );
  } else {
    const confirmed = declared === 'no' && bool(d.noTimberScopeConfirmed);
    attention = confirmed ? 'low' : 'medium';
    b.check(
      {
        id: 'timber',
        label: 'Legally harvested and traded timber',
        dimension: 'data',
        outcome: confirmed ? 'review' : 'missing',
        detail: confirmed
          ? 'The team confirmed that no timber is used, including temporary works and formwork; an assessor has to confirm.'
          : `No timber found in ${scopeComplete ? 'the counted lines' : 'the counted lines, but the model scope is incomplete'}. That does not prove there is no timber: confirm the scope (including temporary timber).`,
      },
      a('timber-scope', 'Confirm whether any timber is used', 'Check site hoarding, formwork, temporary works, doors, joinery and finishes. Record the result.', 'DATA_COMPLETENESS', 1, 'contractor', 'research_reference'),
      'timber_scope_confirmation'
    );
  }

  const plan = obj(d.procurementPlan);
  const planSlot = ev.slots.find((s) => s.slot.id === 'procurement-plan');
  b.check(
    { id: 'plan', label: 'Sustainable procurement plan', dimension: 'data', outcome: bool(plan.exists) ? (planSlot && planSlot.state !== 'missing' ? 'review' : 'partial') : 'missing', detail: bool(plan.exists) ? `Plan exists${str(plan.stage) ? ` (by ${str(plan.stage)})` : ''}${bool(plan.contractsReflect) ? ', reflected in contracts' : ''}. ${planSlot?.state === 'missing' ? 'Upload the plan.' : 'Uploaded; needs review.'}` : 'No procurement plan recorded.' },
    a('plan', 'Confirm the sustainable procurement plan', 'Upload the plan, record the stage by which it existed, and whether contracts reflect it.', 'EVIDENCE_STRENGTH', 2, 'procurement', 'research_reference'),
    'procurement_plan'
  );

  const certs = arr(d.certificates).map((c) => ({ product: str(c.product) ?? '—', scheme: str(c.scheme) ?? '—', holder: str(c.holder), validUntil: str(c.validUntil), reference: str(c.reference) }));
  const certSlot = ev.slots.find((s) => s.slot.id === 'sourcing-certificates');
  const docs = certSlot?.items.length ?? 0;
  const inventory = certs.map((c) => ({ ...c, status: c.reference && docs > 0 ? 'document submitted, not verified' : 'user declaration only' }));
  b.check(
    { id: 'certificates', label: 'Responsible sourcing certificates', dimension: 'data', outcome: !certs.length ? 'missing' : inventory.every((c) => c.status !== 'user declaration only') ? 'review' : 'partial', detail: certs.length ? `${certs.length} certificate(s) listed, ${inventory.filter((c) => c.status === 'user declaration only').length} without a document. Scheme recognition needs current GN18 and an assessor.` : 'No sourcing certificates listed.' },
    a('certificates', 'Request recognised sourcing certification', 'Ask suppliers of the main materials for responsible-sourcing or EMS certificates and record holder, scheme and validity.', 'POSSIBLE_CREDIT_PATH', 2, 'procurement', 'research_reference'),
    'sourcing_certificates'
  );
  return { timberLines: timber.slice(0, 50), timberAttention: attention, certificates: inventory, scopeComplete };
}

// ---------------------------------------------------------------------------
// Mat 04
// ---------------------------------------------------------------------------

function evalMat04(issue: IssueDef, inp: BreeamInput, st: IssueState, b: Builder) {
  const zones = arr(st.data.zones).map((z) => ({ zone: str(z.zone) ?? '—', risk: str(z.risk) ?? '', protection: str(z.protection) ?? '' }));
  const withProtection = zones.filter((z) => z.protection).length;
  b.check(
    { id: 'zones', label: 'Vulnerable zones identified', dimension: 'data', outcome: zones.length ? 'available' : 'missing', detail: zones.length ? `${zones.length} zone(s): ${zones.map((z) => z.zone).slice(0, 4).join(', ')}.` : 'Identify areas exposed to vehicles, trolleys, deliveries, high foot traffic or misuse.' },
    a('zones', 'Identify vulnerable zones', 'List entrances, loading bays, corridors, car parks and other exposed areas with the type of risk.', 'DATA_COMPLETENESS', 2, 'architect', 'research_reference'),
    'vulnerable_zones'
  );
  b.check(
    { id: 'protection', label: 'Protective measures documented', dimension: 'data', outcome: !zones.length ? 'missing' : withProtection === zones.length ? 'available' : withProtection ? 'partial' : 'missing', detail: `${withProtection} of ${zones.length} zones have a protective measure (guards, rails, robust finishes, detailing).` },
    a('protection', 'Document protective measures', 'For each zone, name the protection and upload the detail or specification.', 'EVIDENCE_STRENGTH', 2, 'architect', 'research_reference'),
    'protective_measures'
  );
  const reviewer = str(st.data.reviewerDecision);
  b.check(
    { id: 'review', label: 'Reviewer decision', dimension: 'data', outcome: reviewer ? 'review' : 'missing', detail: reviewer ? `Recorded: ${reviewer}` : 'No architect or expert decision recorded.' },
    a('review', 'Arrange a durability review', 'Ask the architect or assessor to review zones and measures and record the decision.', 'EVIDENCE_STRENGTH', 3, 'architect', 'good_practice'),
    'durability_review'
  );
  return { zones };
}

// ---------------------------------------------------------------------------
// Mat 05
// ---------------------------------------------------------------------------

export type ScenarioComparison = {
  base: { variantId: number; variantName: string; massKg: number; massUnknownLines: number; a1a3Kg: number; aToCKg: number };
  design: { variantId: number; variantName: string; massKg: number; massUnknownLines: number; a1a3Kg: number; aToCKg: number };
  deltaMassKg: number;
  deltaA1a3Kg: number;
  deltaAToCKg: number;
  comparable: boolean;
  issues: string[];
};

function massOf(r: VariantResult) {
  let mass = 0;
  let unknown = 0;
  for (const l of r.lines.filter((x) => x.included)) {
    const parts = l.layers?.length ? l.layers.filter((x) => x.included) : [l];
    for (const p of parts) {
      const m = lineMassKg(p);
      if (m === null) unknown++;
      else mass += m;
    }
  }
  return { mass, unknown };
}

/** Compares two variants only where they are comparable (spec §12). */
export function compareScenarios(base: NonNullable<DesignInput>, design: NonNullable<DesignInput>, functionalEquivalenceConfirmed: boolean): ScenarioComparison {
  const b = massOf(base.result);
  const d = massOf(design.result);
  const issues: string[] = [];
  if (!functionalEquivalenceConfirmed) issues.push('Functional equivalence (same use, area, performance) is not confirmed.');
  const fb = [...base.result.coverage.fullyDeclared].sort().join(',');
  const fd = [...design.result.coverage.fullyDeclared].sort().join(',');
  if (fb !== fd) issues.push('The variants declare different life-cycle modules; only A1–A3 is compared like for like.');
  if (Math.abs(base.result.coverage.pctIncluded - design.result.coverage.pctIncluded) > 5) issues.push(`Counted-line coverage differs (${base.result.coverage.pctIncluded.toFixed(0)}% vs ${design.result.coverage.pctIncluded.toFixed(0)}%).`);
  if (b.unknown || d.unknown) issues.push(`Mass unknown for ${b.unknown} + ${d.unknown} line(s) without a verified density; mass comparison is partial.`);
  return {
    base: { variantId: base.variantId, variantName: base.variantName, massKg: b.mass, massUnknownLines: b.unknown, a1a3Kg: base.result.totals['A1-A3'], aToCKg: base.result.totals['A-C_declared'] },
    design: { variantId: design.variantId, variantName: design.variantName, massKg: d.mass, massUnknownLines: d.unknown, a1a3Kg: design.result.totals['A1-A3'], aToCKg: design.result.totals['A-C_declared'] },
    deltaMassKg: d.mass - b.mass,
    deltaA1a3Kg: design.result.totals['A1-A3'] - base.result.totals['A1-A3'],
    deltaAToCKg: design.result.totals['A-C_declared'] - base.result.totals['A-C_declared'],
    comparable: issues.length === 0,
    issues,
  };
}

export const PHASE_LABELS: Record<EfficiencyPhase, string> = {
  PREPARATION_AND_BRIEF: 'Preparation and brief',
  CONCEPT_DESIGN: 'Concept design',
  DEVELOPED_DESIGN: 'Developed design',
  TECHNICAL_DESIGN: 'Technical design',
  CONSTRUCTION: 'Construction',
};

function evalMat05(issue: IssueDef, inp: BreeamInput, st: IssueState, b: Builder) {
  const d = st.data;
  const phases = obj(d.phases);
  const rows = EFFICIENCY_PHASES.map((ph) => {
    const p = obj(phases[ph]);
    const filled = ['objectives', 'options', 'decisions', 'results'].filter((k) => str(p[k])).length;
    return { phase: ph, label: PHASE_LABELS[ph], objectives: str(p.objectives), options: str(p.options), decisions: str(p.decisions), results: str(p.results), documented: !!(str(p.objectives) && str(p.decisions)), filled };
  });
  const documented = rows.filter((r) => r.documented).length;
  b.check(
    { id: 'phases', label: 'Phase-by-phase efficiency record', dimension: 'data', outcome: documented === rows.length ? 'available' : documented ? 'partial' : 'missing', detail: `${documented} of ${rows.length} phases have objectives and decisions recorded. A single late scenario does not replace the process record.` },
    a('phases', 'Record material-efficiency decisions per phase', `Add objectives, options, decisions and results for: ${rows.filter((r) => !r.documented).map((r) => r.label).join(', ')}.`, 'EVIDENCE_STRENGTH', 2, 'design team', 'research_reference'),
    'phase_decision_records'
  );
  let comparison: ScenarioComparison | null = null;
  if (inp.baseline && inp.design && inp.baseline.variantId !== inp.design.variantId) comparison = compareScenarios(inp.baseline, inp.design, bool(d.functionalEquivalenceConfirmed));
  b.check(
    { id: 'comparison', label: 'Quantified option comparison', dimension: 'data', outcome: !comparison ? 'missing' : comparison.comparable ? 'available' : 'review', detail: !comparison ? 'Choose a comparison variant to quantify material and GWP changes.' : comparison.comparable ? 'Variants are comparable.' : comparison.issues.join(' ') },
    a('comparison', 'Compare a lower-material option', 'Pick a comparison variant (e.g. lighter structure, reused material) and confirm functional equivalence.', 'LOWER_MATERIAL_USE', 2, 'design team', 'good_practice', { label: 'Open the project', href: `/projects/${inp.projectId}` }),
    'comparison_variant'
  );
  if (bool(d.structuralChange)) {
    b.check(
      { id: 'engineer', label: 'Structural engineer approval', dimension: 'data', outcome: bool(d.engineerApproved) ? 'review' : 'failed', detail: bool(d.engineerApproved) ? 'The team records engineer approval of the structural change; keep the approval as evidence.' : 'The option changes structural material without a recorded engineer approval.' },
      a('engineer', 'Get qualified engineer review', 'Structural quantity reductions remain an engineering decision; record the engineer’s approval before relying on them.', 'EVIDENCE_STRENGTH', 1, 'structural engineer', 'good_practice'),
      'structural_engineer_approval'
    );
  }
  const reduced = comparison && comparison.deltaMassKg < 0;
  return {
    phases: rows,
    comparison,
    note: reduced && documented < rows.length ? 'Material mass is lower in the design variant, but the phase evidence is incomplete, so the issue remains partial.' : null,
  };
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

export function evaluateIssue(issue: IssueDef, inp: BreeamInput): IssueEvaluation {
  const st = inp.states.get(issue.code) ?? emptyState();
  const na = st.notApplicable && !!st.notApplicableReason;
  const ev = evidenceOf(issue, inp.evidence, inp.context.stage, na);
  const b = new Builder(issue);
  let facts: Record<string, unknown> = {};
  if (!na) {
    if (issue.code === 'Mat 01') facts = evalMat01(issue, inp, st, b, ev);
    else if (issue.code === 'Mat 02') facts = evalMat02(issue, inp, st, b);
    else if (issue.code === 'Mat 03') facts = evalMat03(issue, inp, st, b, ev);
    else if (issue.code === 'Mat 04') facts = evalMat04(issue, inp, st, b);
    else if (issue.code === 'Mat 05') facts = evalMat05(issue, inp, st, b);
    for (const s of ev.slots) {
      b.check(
        { id: `ev:${s.slot.id}`, label: s.slot.label, dimension: 'evidence', outcome: s.state === 'accepted' ? 'available' : s.state === 'pending' ? 'review' : 'missing', detail: s.state === 'accepted' ? `${s.items.length} item(s), accepted by the team (not an assessor decision).` : s.state === 'pending' ? `${s.items.length} item(s) waiting for review.` : 'Nothing uploaded.' },
        { id: `ev-${s.slot.id}`, title: `Upload: ${s.slot.label}`, detail: 'Upload the document on this issue’s page; it is stored unchanged with its SHA-256.', impact: 'EVIDENCE_STRENGTH', priority: 3, owner: 'design team', basis: s.slot.provenance.sourceStatus === 'CURRENT_OFFICIAL_GUIDANCE' ? 'research_reference' : 'research_reference', link: null }
      );
    }
    if (st.expertReviewRequested) b.check({ id: 'expert', label: 'Expert review requested', dimension: 'evidence', outcome: 'review', detail: 'The team asked for a qualified review of this issue.' });
  }
  const research = facts.research as { indicativeReferencePoints: number } | undefined;
  return {
    projectId: inp.projectId,
    scheme: 'BREEAM_INTERNATIONAL_NC',
    targetVersion: '7.1',
    category: 'Materials',
    issueCode: issue.code,
    issue,
    dataReadiness: dataReadiness(na, b.checks),
    evidenceReadiness: evidenceReadiness(na, ev.counts, ev.any, str(st.data.qualifiedReviewer)),
    ruleStatus: 'RULE_NOT_VERIFIED',
    officialCreditAward: null,
    officialWeightedScore: null,
    indicatedReferencePoints: research ? research.indicativeReferencePoints : null,
    checks: b.checks,
    missingInputs: [...new Set(b.missing)],
    actions: b.actions.sort((x, y) => x.priority - y.priority),
    evidenceCounts: ev.counts,
    facts: { ...facts, input: st.data, evidenceSlots: ev.slots.map((s) => ({ id: s.slot.id, label: s.slot.label, state: s.state, items: s.items.map((i) => i.id) })) },
    sources: issue.provenance.map((p) => ({ kind: SOURCES[p.sourceId].title, url: p.sourceUrl, printedPages: p.printPages, status: p.sourceStatus })),
    notApplicable: na,
  };
}

// ---------------------------------------------------------------------------
// Weighted scoring adapter (spec §12): feature-flagged, always blocked in this catalog
// ---------------------------------------------------------------------------

export type CategoryWeights = { country: string; assessmentType: string; weights: Record<string, number>; sourceStatus: string; productionScoringEnabled: boolean };
export type WeightedScoreResult = { available: false; reasons: string[] } | { available: true; percent: number };

export function weightedScore(ctx: Pick<BreeamContext, 'country' | 'assessmentType'>, weights: CategoryWeights | null): WeightedScoreResult {
  const reasons: string[] = [];
  if (!weights) reasons.push('No validated national category weights for this project.');
  else {
    if (!ctx.country || weights.country.toUpperCase() !== ctx.country.toUpperCase()) reasons.push(`The weights are for ${weights.country}, not ${ctx.country ?? 'an unspecified country'}; example weights of another country are never used.`);
    if (weights.sourceStatus !== 'VERIFIED_FOR_V7_1') reasons.push(`Weights are ${weights.sourceStatus}, not verified for v7.1.`);
    if (!weights.productionScoringEnabled) reasons.push('Production scoring is disabled for this rule set.');
  }
  reasons.push('Issue credits, minimum standards, exclusions and innovation credits are not verified for v7.1, so no weighted BREEAM result or rating is computed.');
  return { available: false, reasons };
}

const TARGET_LABEL: Record<TargetRating, string> = { PASS: 'Pass', GOOD: 'Good', VERY_GOOD: 'Very Good', EXCELLENT: 'Excellent', OUTSTANDING: 'Outstanding' };
export const targetLabel = (t: TargetRating) => TARGET_LABEL[t];

export function evaluateMaterials(inp: BreeamInput): BreeamOverview {
  const issues = ISSUES.map((i) => evaluateIssue(i, inp));
  const actions = issues.flatMap((i) => i.actions).sort((x, y) => x.priority - y.priority || x.issueCode.localeCompare(y.issueCode));
  const targetStatement: string[] = [];
  if (inp.targetRating) {
    targetStatement.push(`Target: BREEAM ${TARGET_LABEL[inp.targetRating]} — your aspiration only. The app does not forecast a rating from Materials data.`);
    const timber = issues.find((i) => i.issueCode === 'Mat 03')?.checks.find((c) => c.id === 'timber');
    if (timber && timber.outcome !== 'available') targetStatement.push('Open item for any rating: the legally harvested and traded timber prerequisite (v7 references) is not demonstrated on current evidence.');
    if (inp.targetRating === 'EXCELLENT' || inp.targetRating === 'OUTSTANDING')
      targetStatement.push('Minimum standards for this rating level are not verified for v7.1 and are not checked here; confirm them with your assessor.');
  }
  const sum = (k: keyof EvidenceCounts) => issues.reduce((s, i) => s + i.evidenceCounts[k], 0);
  return {
    catalogVersion: BREEAM_CATALOG_VERSION,
    disclaimer: BREEAM_DISCLAIMER,
    context: inp.context,
    targetRating: inp.targetRating,
    targetStatement,
    design: inp.design ? { variantId: inp.design.variantId, variantName: inp.design.variantName } : null,
    issues,
    actions,
    weightedScore: weightedScore(inp.context, null),
    totals: { ready: sum('ready'), missing: sum('missing'), needsReview: sum('needsReview'), notApplicable: sum('notApplicable') },
  };
}

/** Issues whose evaluation changes between two overviews (what-if). Baselines are not modified. */
export function scenarioDiff(before: BreeamOverview, after: BreeamOverview) {
  return after.issues
    .map((x) => {
      const b = before.issues.find((y) => y.issueCode === x.issueCode)!;
      const changed = x.checks.filter((c) => {
        const p = b.checks.find((q) => q.id === c.id);
        return !p || p.outcome !== c.outcome || p.detail !== c.detail;
      });
      return { issueCode: x.issueCode, before: b.dataReadiness, after: x.dataReadiness, changes: changed.map((c) => `${c.label}: ${c.detail}`) };
    })
    .filter((d) => d.before !== d.after || d.changes.length);
}
