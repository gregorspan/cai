/**
 * BREEAM Materials Intelligence: types.
 *
 * Kept apart from the LEED types on purpose. LEED counts points against level thresholds; BREEAM
 * weights categories, has issue credits, minimum standards and special conditions. None of that
 * can be computed here: the v7.1 technical manual has not been reviewed, so this module reports
 * data readiness and evidence readiness only. `officialCreditAward` and `officialWeightedScore`
 * are always null unless a verified v7.1 rule exists (none does in this catalog).
 */

/** How far a rule, point value, threshold or evidence requirement can be trusted (spec §3.2). */
export const RULE_STATES = [
  'VERIFIED_FOR_V7_1',
  'CURRENT_OFFICIAL_GUIDANCE',
  'OFFICIAL_PRE_RELEASE_REFERENCE',
  'THIRD_PARTY_UNVERIFIED',
  'UNVERIFIED_OR_CONFLICTING',
  'RETIRED',
] as const;
export type RuleState = (typeof RULE_STATES)[number];

/** Statuses of an issue or a check (spec §5.3). OFFICIALLY_AWARDED is deliberately absent. */
export const BREEAM_STATUSES = [
  'NOT_ASSESSED',
  'NOT_APPLICABLE',
  'MISSING_DATA',
  'PARTIAL_DATA',
  'EVIDENCE_SUBMITTED',
  'REVIEW_REQUIRED',
  'ADVISORY_CHECK_PASSED',
  'ADVISORY_CHECK_FAILED',
  'RULE_NOT_VERIFIED',
  'ASSESSED_BY_QUALIFIED_REVIEWER',
] as const;
export type BreeamStatus = (typeof BREEAM_STATUSES)[number];

export type SourceId = 'S1' | 'S2' | 'S3' | 'S4' | 'S5';

export type SourceDef = {
  id: SourceId;
  title: string;
  publisher: string;
  version: string;
  date: string;
  url: string | null;
  status: RuleState;
  /** What this source may be used for in the app */
  use: string;
  /** Whether the full text was reviewed for this catalog */
  reviewed: 'full' | 'partial' | 'not_reviewed';
};

/** Provenance of one rule, value or requirement (spec §3.2). */
export type RuleProvenance = {
  scheme: 'BREEAM_INTERNATIONAL_NC';
  targetVersion: '7.1';
  issueCode: string;
  sourceId: SourceId;
  sourceVersion: string;
  sourceStatus: RuleState;
  sourceUrl: string | null;
  /** 1-based printed page(s), when known */
  printPages: string | null;
  lastVerifiedAt: string | null;
  applicabilityReview: 'REQUIRED' | 'DONE';
  productionScoringEnabled: false;
};

/** A reference value (e.g. a historical credit maximum). Never an award. */
export type ReferenceValue = {
  key: string;
  label: string;
  value: number | string;
  provenance: RuleProvenance;
};

export type DesignStage = 'EARLY_DESIGN' | 'TECHNICAL_DESIGN' | 'POST_CONSTRUCTION';
export const DESIGN_STAGES: { key: DesignStage; label: string }[] = [
  { key: 'EARLY_DESIGN', label: 'Early design' },
  { key: 'TECHNICAL_DESIGN', label: 'Technical design' },
  { key: 'POST_CONSTRUCTION', label: 'Post-construction' },
];

export const EFFICIENCY_PHASES = ['PREPARATION_AND_BRIEF', 'CONCEPT_DESIGN', 'DEVELOPED_DESIGN', 'TECHNICAL_DESIGN', 'CONSTRUCTION'] as const;
export type EfficiencyPhase = (typeof EFFICIENCY_PHASES)[number];

export const TARGET_RATINGS = ['PASS', 'GOOD', 'VERY_GOOD', 'EXCELLENT', 'OUTSTANDING'] as const;
export type TargetRating = (typeof TARGET_RATINGS)[number];

export const FIT_OUT_TYPES = ['FULLY_FITTED', 'SHELL_AND_CORE', 'SHELL_ONLY'] as const;
export type FitOutType = (typeof FIT_OUT_TYPES)[number];

/** Project BREEAM context (spec §11 ProjectBreeamContext). Every field is user-entered. */
export type BreeamContext = {
  country: string | null;
  buildingType: string | null;
  fitOut: FitOutType | null;
  assessmentType: string | null;
  stage: DesignStage | null;
  /** Gross internal area in m². Not the app's GFA: they are different measures. */
  giaM2: number | null;
  /** Where the GIA comes from (drawing, measurement report…) */
  giaSource: string | null;
  /** Date the products were specified, for EPD validity at specification (ISO date) */
  specificationDate: string | null;
  /** Developer/researcher toggle for the Mat 02 v7.0 research calculator; off by default */
  researchMode: boolean;
};

export const emptyContext = (): BreeamContext => ({
  country: null,
  buildingType: null,
  fitOut: null,
  assessmentType: null,
  stage: null,
  giaM2: null,
  giaSource: null,
  specificationDate: null,
  researchMode: false,
});

/** EPD kinds (spec §7). Set by a user; the app never infers it as verified. */
export const EPD_KINDS = ['product_specific', 'manufacturer_average', 'generic'] as const;
export type EpdKind = (typeof EPD_KINDS)[number];

/** Evidence slot an issue expects. `stages` limits it to certain design stages. */
export type EvidenceSlot = { id: string; label: string; stages?: DesignStage[]; provenance: RuleProvenance };

export type IssueDef = {
  code: 'Mat 01' | 'Mat 02' | 'Mat 03' | 'Mat 04' | 'Mat 05';
  /** URL-safe key, e.g. mat01 */
  key: string;
  name: string;
  priority: 'P0' | 'P0/P1' | 'P1' | 'P2';
  /** What the issue tries to achieve, in our own words */
  aim: string;
  /** How the app helps */
  appSupport: string;
  automation: string;
  evidence: EvidenceSlot[];
  /** Historical/research reference values, never awards */
  reference: ReferenceValue[];
  /** Name and existence of the issue */
  provenance: RuleProvenance[];
  guardrails: string[];
};

// ---------------------------------------------------------------------------
// Evaluation output
// ---------------------------------------------------------------------------

export type CheckOutcome = 'available' | 'partial' | 'missing' | 'review' | 'failed' | 'not_applicable';

export type Check = {
  id: string;
  label: string;
  /** Data completeness (do we have the numbers) or evidence sufficiency (linked, dated, reviewed) */
  dimension: 'data' | 'evidence';
  outcome: CheckOutcome;
  detail: string;
};

export type ImpactType = 'DATA_COMPLETENESS' | 'EVIDENCE_STRENGTH' | 'LOWER_GWP' | 'LOWER_MATERIAL_USE' | 'POSSIBLE_CREDIT_PATH';

export type BreeamAction = {
  key: string;
  issueCode: string;
  title: string;
  detail: string;
  impact: ImpactType;
  /** 1 = highest */
  priority: number;
  /** Who would normally do it */
  owner: 'design team' | 'LCA practitioner' | 'contractor' | 'procurement' | 'structural engineer' | 'BREEAM assessor' | 'architect';
  /** Whether the step rests on a verified v7.1 rule (never, here) or a research reference */
  basis: 'verified_v7_1' | 'research_reference' | 'good_practice';
  link: { label: string; href: string } | null;
};

export type EvidenceCounts = { ready: number; missing: number; needsReview: number; notApplicable: number };

export type IssueEvaluation = {
  projectId: number;
  scheme: 'BREEAM_INTERNATIONAL_NC';
  targetVersion: '7.1';
  category: 'Materials';
  issueCode: string;
  issue: IssueDef;
  dataReadiness: BreeamStatus;
  evidenceReadiness: BreeamStatus;
  ruleStatus: 'RULE_NOT_VERIFIED';
  /** Always null: no verified v7.1 rule exists in this catalog */
  officialCreditAward: null;
  officialWeightedScore: null;
  /** Only the Mat 02 research calculator in research mode; historical v7 reference points, not credits */
  indicatedReferencePoints: number | null;
  checks: Check[];
  missingInputs: string[];
  actions: BreeamAction[];
  evidenceCounts: EvidenceCounts;
  /** Issue-specific facts for the detail page */
  facts: Record<string, unknown>;
  sources: { kind: string; url: string | null; printedPages: string | null; status: RuleState }[];
  notApplicable: boolean;
};

/** Evidence row as the evaluator sees it (shared table with LEED, scoped by assessment). */
export type BreeamEvidence = {
  id: number;
  issueCode: string;
  slotId: string | null;
  evidenceType: 'document' | 'structured_data' | 'declaration' | 'official_decision';
  filename: string | null;
  verification: 'submitted' | 'accepted' | 'rejected' | 'needs_review';
  declaration: string | null;
  sha256: string | null;
  createdAt: string;
};
