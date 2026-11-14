/**
 * Certification Intelligence: shared types.
 *
 * A certification catalog (data) is kept separate from the evaluation, scoring and
 * recommendation logic (code). Catalogs are versioned TypeScript modules under ./catalogs;
 * every stored assessment records the catalog version it was evaluated against.
 *
 * Nothing in this module awards official certification. "Substantiated" points are an internal
 * readiness signal backed by deterministic checks, never an official LEED/GBCI decision.
 */

/** How a source fact was verified when the catalog was written. */
export type Verification = 'official' | 'secondary' | 'unverified';

export type CriterionType = 'prerequisite' | 'credit';

/** How a requirement can be assessed (spec §6.2). */
export type AssessmentMode = 'automated' | 'semi_automated' | 'manual';

export const ASSESSMENT_STATUSES = [
  'NOT_ASSESSED',
  'MISSING_DATA',
  'EVIDENCE_SUBMITTED',
  'AUTO_CHECK_PASSED',
  'NOT_MET',
  'NEEDS_EXPERT_REVIEW',
  'NOT_APPLICABLE',
  'OFFICIALLY_CONFIRMED',
] as const;
export type AssessmentStatus = (typeof ASSESSMENT_STATUSES)[number];

/** A source reference. Summaries in the catalog are our own words; the official text stays at the source. */
export type SourceRef = { label: string; url: string };

export type Pathway = {
  id: string;
  name: string;
  /** Maximum points of this pathway; null = not verified (never counted) */
  points: number | null;
  /**
   * Pathways sharing an exclusive group cannot be combined: only the best one counts.
   * Pathways without a group (or in different groups) add up, capped at the criterion maximum.
   */
  exclusiveGroup?: string;
  notes?: string;
};

export type RequirementDef = {
  id: string;
  label: string;
  mode: AssessmentMode;
  /** Evidence a reviewer would expect for this requirement (documents or structured data) */
  evidence?: string;
};

/** Built-in automated evaluators. Criteria without one are assessed from evidence only. */
export type EvaluatorKey = 'embodied_carbon_quantify' | 'embodied_carbon_reduce';

export type CriterionDef = {
  /** Unique internal id: `<scheme id>:<code>` */
  id: string;
  /** Official code, e.g. MRp2 */
  code: string;
  name: string;
  categoryCode: string;
  type: CriterionType;
  /** Maximum points; always null for prerequisites; null for credits whose value is not verified */
  maxPoints: number | null;
  pathways: Pathway[];
  /** One or two sentences in our own words; not a copy of the rating system */
  summary: string;
  whyItMatters?: string;
  requirements: RequirementDef[];
  /** Overall automation level, the highest available for any requirement */
  automation: AssessmentMode;
  evaluator?: EvaluatorKey;
  sources: SourceRef[];
  verification: Verification;
  /** ISO date when the source was last checked */
  lastVerified: string;
  /** Free-text caveats about this entry (e.g. "point split per option not verified") */
  notes?: string[];
};

export type CategoryDef = { code: string; name: string; maxPoints: number | null; verification: Verification; sources: SourceRef[] };

export type LevelDef = { key: string; name: string; minPoints: number; maxPoints: number | null };

/** Extra conditions a level needs beyond points (e.g. Platinum requirements). */
export type LevelRequirementDef = {
  id: string;
  level: string;
  text: string;
  /** Criteria the requirement depends on, if any */
  criterionCodes: string[];
  verification: Verification;
  sources: SourceRef[];
};

export type MinimumProgramRequirement = { id: string; name: string; summary: string; sources: SourceRef[]; verification: Verification };

export type CertificationScheme = {
  /** e.g. "leed-v5-bdc-nc" */
  id: string;
  systemKey: string;
  systemName: string;
  name: string;
  version: string;
  projectType: string;
  /** Version of this catalog module; bump on any change to criteria, points or rules */
  catalogVersion: string;
  /** Rating-system edition the catalog was built from */
  edition: string;
  retrieved: string;
  totalPoints: number | null;
  levels: LevelDef[];
  levelRequirements: LevelRequirementDef[];
  categories: CategoryDef[];
  criteria: CriterionDef[];
  mprs: MinimumProgramRequirement[];
  /** Known gaps in the catalog, shown to users */
  gaps: string[];
  disclaimer: string;
};

/** A certification system listed in the app. Systems without a verified catalog are shown as not available. */
export type CertificationSystem = {
  key: string;
  name: string;
  available: boolean;
  /** Shown when `available` is false */
  unavailableReason?: string;
  schemes: { id: string; name: string; available: boolean }[];
};

// ---------------------------------------------------------------------------
// Project-side state (what users entered) — loaded from the database
// ---------------------------------------------------------------------------

export type EvidenceVerification = 'submitted' | 'accepted' | 'rejected' | 'needs_review';

export type EvidenceItem = {
  id: number;
  criterionCode: string;
  requirementId: string | null;
  evidenceType: 'document' | 'structured_data' | 'declaration' | 'official_decision';
  filename: string | null;
  verification: EvidenceVerification;
  /** Values extracted by AI or typed by a user; never trusted without review */
  extractedValues: Record<string, unknown> | null;
  sourcePage: number | null;
  declaration: string | null;
  reviewerId: number | null;
  updatedAt: string;
};

export type CriterionState = {
  criterionCode: string;
  /** User says the criterion does not apply; needs a justification */
  notApplicable: boolean;
  notApplicableReason: string | null;
  /** Pathways the team is pursuing */
  selectedPathways: string[];
  /** Points the user claims (category C); never verified by itself */
  declaredPoints: number | null;
  declaredNote: string | null;
  /** The team asked for an expert review */
  expertReviewRequested: boolean;
  /** A reviewer recorded that the requirement is not met */
  markedNotMet: boolean;
  /** Officially awarded points (category D), only with an official decision as evidence */
  officialPoints: number | null;
  officialReference: string | null;
  /** Structured inputs specific to the criterion (e.g. hotspot strategies, scope confirmations) */
  data: Record<string, unknown>;
};

export const emptyState = (criterionCode: string): CriterionState => ({
  criterionCode,
  notApplicable: false,
  notApplicableReason: null,
  selectedPathways: [],
  declaredPoints: null,
  declaredNote: null,
  expertReviewRequested: false,
  markedNotMet: false,
  officialPoints: null,
  officialReference: null,
  data: {},
});

// ---------------------------------------------------------------------------
// Evaluation output
// ---------------------------------------------------------------------------

export type RequirementOutcome = 'pass' | 'fail' | 'missing' | 'pending' | 'not_assessed';

export type RequirementResult = {
  id: string;
  label: string;
  mode: AssessmentMode;
  outcome: RequirementOutcome;
  /** What was found or what is missing, in plain words */
  detail: string;
  /** Requires confirmation by a qualified person even when it passes */
  needsExpertReview?: boolean;
};

export type EvaluatorResult = {
  requirements: RequirementResult[];
  /** Points a deterministic rule substantiates (only credits, only with verified thresholds) */
  ruleGrantedPoints: number | null;
  /** Free-form data shown on the criterion page (hotspots, reductions, coverage…) */
  facts: Record<string, unknown>;
  /** Conclusions that a qualified person has to confirm */
  expertReview: string[];
  /** Methodological limitations of this automated result */
  limitations: string[];
};

export type CriterionResult = {
  criterion: CriterionDef;
  status: AssessmentStatus;
  /** One sentence: why this status */
  statusReason: string;
  requirements: RequirementResult[];
  evaluator: EvaluatorResult | null;
  evidence: EvidenceItem[];
  state: CriterionState;
  points: {
    max: number | null;
    /** A: internally substantiated (deterministic check passed) */
    substantiated: number;
    /** B: additional potential, subject to evidence and validation */
    potential: number;
    /** C: user-declared, unverified */
    declared: number;
    /** D: officially awarded */
    official: number;
    /** The maximum is not verified, so nothing is counted for this credit */
    unverifiedMax: boolean;
    /** How the numbers were derived */
    explanation: string[];
  };
  /** Evidence completeness: required evidence items with at least one non-rejected document */
  evidenceCompleteness: { required: number; provided: number };
  missing: string[];
};
