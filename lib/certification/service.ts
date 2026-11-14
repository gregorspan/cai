/**
 * Database side of Certification Intelligence: loads project state, runs the pure engines and
 * records changes. Every function takes an already team-checked project (callers use
 * requireProject / pageTeam), and every query is scoped by the assessment id of that project.
 */
import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import {
  assessmentEvidence,
  assessmentHistory,
  certificationActions,
  certificationAssessments,
  criterionAssessments,
  variants,
  type AssessmentEvidenceRow,
  type CertificationAssessmentRow,
  type Project,
} from '@/lib/db/schema';
import { computeForVariant } from '@/lib/variants/calc';
import { todayIso } from '@/lib/epd/quality';
import { HttpError } from '@/lib/auth/team';
import { DEFAULT_SCHEME_ID, getScheme } from './catalogs';
import { assess, type ReadinessAssessment } from './assessment';
import type { ProposedDesign } from './rules/embodied-carbon';
import type { CertificationScheme, CriterionState, EvidenceItem } from './types';

export type AssessmentContext = {
  row: CertificationAssessmentRow;
  scheme: CertificationScheme;
  assessment: ReadinessAssessment;
  /** Ready variants of the project, for the scenario pickers */
  variants: { id: number; name: string }[];
  actionStates: Map<string, { status: string; note: string | null; updatedAt: Date }>;
};

export const certificationHref = (projectId: number) => `/projects/${projectId}/certification`;

export async function findAssessment(projectId: number, schemeId = DEFAULT_SCHEME_ID) {
  const [row] = await db
    .select()
    .from(certificationAssessments)
    .where(and(eq(certificationAssessments.projectId, projectId), eq(certificationAssessments.schemeId, schemeId)));
  return row ?? null;
}

/** Creates the assessment of a project (idempotent). The first ready variant becomes the design. */
export async function ensureAssessment(project: Project, userId: number, schemeId = DEFAULT_SCHEME_ID): Promise<CertificationAssessmentRow> {
  const scheme = getScheme(schemeId);
  if (!scheme) throw new HttpError(400, 'This certification scheme is not available.');
  const existing = await findAssessment(project.id, schemeId);
  if (existing) return existing;
  const [first] = await db.select({ id: variants.id }).from(variants).where(and(eq(variants.projectId, project.id), eq(variants.status, 'ready'))).orderBy(variants.id).limit(1);
  const [row] = await db
    .insert(certificationAssessments)
    .values({ projectId: project.id, schemeId, catalogVersion: scheme.catalogVersion, designVariantId: first?.id ?? null, createdBy: userId })
    .onConflictDoNothing()
    .returning();
  const out = row ?? (await findAssessment(project.id, schemeId));
  if (!out) throw new HttpError(500, 'Could not create the assessment.');
  if (row) await log(out.id, null, 'created', { schemeId, catalogVersion: scheme.catalogVersion }, userId, scheme.catalogVersion);
  return out;
}

export async function log(assessmentId: number, criterionCode: string | null, event: string, detail: Record<string, unknown>, userId: number | null, catalogVersion?: string) {
  await db.insert(assessmentHistory).values({ assessmentId, criterionCode, event, detail, userId, catalogVersion: catalogVersion ?? null });
}

const toEvidence = (e: Omit<AssessmentEvidenceRow, 'data'>): EvidenceItem => ({
  id: e.id,
  criterionCode: e.criterionCode,
  requirementId: e.requirementId,
  evidenceType: e.evidenceType,
  filename: e.filename,
  verification: e.verification,
  extractedValues: (e.extractedValues as Record<string, unknown> | null) ?? null,
  sourcePage: e.sourcePage,
  declaration: e.declaration,
  reviewerId: e.reviewerId,
  updatedAt: e.updatedAt.toISOString(),
});

/** Evidence rows without file bytes. */
export async function listEvidence(assessmentId: number) {
  return db
    .select({
      id: assessmentEvidence.id,
      assessmentId: assessmentEvidence.assessmentId,
      criterionCode: assessmentEvidence.criterionCode,
      requirementId: assessmentEvidence.requirementId,
      evidenceType: assessmentEvidence.evidenceType,
      filename: assessmentEvidence.filename,
      mimeType: assessmentEvidence.mimeType,
      sizeBytes: assessmentEvidence.sizeBytes,
      sha256: assessmentEvidence.sha256,
      extractedValues: assessmentEvidence.extractedValues,
      sourcePage: assessmentEvidence.sourcePage,
      declaration: assessmentEvidence.declaration,
      verification: assessmentEvidence.verification,
      reviewerId: assessmentEvidence.reviewerId,
      reviewedAt: assessmentEvidence.reviewedAt,
      reviewNote: assessmentEvidence.reviewNote,
      uploadedBy: assessmentEvidence.uploadedBy,
      createdAt: assessmentEvidence.createdAt,
      updatedAt: assessmentEvidence.updatedAt,
    })
    .from(assessmentEvidence)
    .where(eq(assessmentEvidence.assessmentId, assessmentId))
    .orderBy(desc(assessmentEvidence.createdAt));
}

async function loadStates(assessmentId: number): Promise<Map<string, CriterionState>> {
  const rows = await db.select().from(criterionAssessments).where(eq(criterionAssessments.assessmentId, assessmentId));
  return new Map(
    rows.map((r) => [
      r.criterionCode,
      {
        criterionCode: r.criterionCode,
        notApplicable: r.notApplicable,
        notApplicableReason: r.notApplicableReason,
        selectedPathways: r.selectedPathways,
        declaredPoints: r.declaredPoints,
        declaredNote: r.declaredNote,
        expertReviewRequested: r.expertReviewRequested,
        markedNotMet: r.markedNotMet,
        officialPoints: r.officialPoints,
        officialReference: r.officialReference,
        data: (r.data as Record<string, unknown>) ?? {},
      },
    ])
  );
}

/** A ready variant of this project as a design input, computed by the existing engine. */
async function designOf(projectId: number, variantId: number | null, allStages: boolean): Promise<ProposedDesign> {
  if (!variantId) return null;
  const [v] = await db.select().from(variants).where(and(eq(variants.id, variantId), eq(variants.projectId, projectId)));
  if (!v || v.status !== 'ready') return null;
  const { result } = await computeForVariant(v.id, { allStages });
  return { variantId: v.id, variantName: v.name, result };
}

/**
 * Loads and evaluates the assessment. `designOverride` evaluates another variant as the design
 * without storing it (what-if); nothing is written in that case.
 */
export async function loadAssessment(project: Project, row: CertificationAssessmentRow, allStages: boolean, designOverride?: number): Promise<AssessmentContext> {
  const scheme = getScheme(row.schemeId);
  if (!scheme) throw new HttpError(400, 'This certification scheme is not available.');
  const [states, ev, actionRows, vs] = await Promise.all([
    loadStates(row.id),
    listEvidence(row.id),
    db.select().from(certificationActions).where(eq(certificationActions.assessmentId, row.id)),
    db.select({ id: variants.id, name: variants.name }).from(variants).where(and(eq(variants.projectId, project.id), eq(variants.status, 'ready'))).orderBy(variants.id),
  ]);
  const designId = designOverride ?? row.designVariantId;
  const [design, baseline] = await Promise.all([designOf(project.id, designId, allStages), designOf(project.id, row.baselineVariantId, allStages)]);
  const assessment = assess(
    { scheme, states, evidence: ev.map(toEvidence), design, baseline, allStages, today: todayIso() },
    row.targetLevel,
    { projectId: project.id, designVariantId: design?.variantId ?? null, certificationHref: certificationHref(project.id) }
  );
  return {
    row,
    scheme,
    assessment,
    variants: vs,
    actionStates: new Map(actionRows.map((a) => [a.actionKey, { status: a.status, note: a.note, updatedAt: a.updatedAt }])),
  };
}

/**
 * Appends a history entry for every criterion whose evaluated status changed since the last
 * recorded evaluation (append-only). Called after any change to inputs.
 */
export async function recordEvaluation(ctx: AssessmentContext, userId: number | null) {
  const [last] = await db
    .select()
    .from(assessmentHistory)
    .where(and(eq(assessmentHistory.assessmentId, ctx.row.id), eq(assessmentHistory.event, 'evaluated')))
    .orderBy(desc(assessmentHistory.createdAt), desc(assessmentHistory.id))
    .limit(1);
  const prev = ((last?.detail as { statuses?: Record<string, string> } | undefined)?.statuses ?? {}) as Record<string, string>;
  const statuses = Object.fromEntries(ctx.assessment.results.map((r) => [r.criterion.code, r.status]));
  const changed = Object.entries(statuses).filter(([k, s]) => prev[k] !== s);
  if (!changed.length && last) return;
  const t = ctx.assessment.totals;
  await log(
    ctx.row.id,
    null,
    'evaluated',
    {
      statuses,
      changed: Object.fromEntries(changed.map(([k, s]) => [k, { from: prev[k] ?? null, to: s }])),
      points: { substantiated: t.substantiated, potential: t.potential, declared: t.declared, official: t.official },
      designVariantId: ctx.row.designVariantId,
      baselineVariantId: ctx.row.baselineVariantId,
    },
    userId,
    ctx.scheme.catalogVersion
  );
  if (ctx.row.catalogVersion !== ctx.scheme.catalogVersion)
    await db.update(certificationAssessments).set({ catalogVersion: ctx.scheme.catalogVersion, updatedAt: new Date() }).where(eq(certificationAssessments.id, ctx.row.id));
}

export async function historyOf(assessmentId: number, limit = 200) {
  return db.select().from(assessmentHistory).where(eq(assessmentHistory.assessmentId, assessmentId)).orderBy(desc(assessmentHistory.createdAt), desc(assessmentHistory.id)).limit(limit);
}

export type CriterionPatch = Partial<
  Pick<CriterionState, 'notApplicable' | 'notApplicableReason' | 'selectedPathways' | 'declaredPoints' | 'declaredNote' | 'expertReviewRequested' | 'markedNotMet' | 'officialPoints' | 'officialReference' | 'data'>
>;

/** Upserts the user-entered state of one criterion and logs the change. */
export async function updateCriterion(assessmentId: number, code: string, patch: CriterionPatch, userId: number) {
  const [cur] = await db.select().from(criterionAssessments).where(and(eq(criterionAssessments.assessmentId, assessmentId), eq(criterionAssessments.criterionCode, code)));
  const values = {
    ...patch,
    ...(patch.data ? { data: { ...((cur?.data as Record<string, unknown>) ?? {}), ...patch.data } } : {}),
    ...(patch.declaredPoints !== undefined || patch.declaredNote !== undefined ? { declaredBy: userId } : {}),
    updatedBy: userId,
    updatedAt: new Date(),
  };
  if (cur) await db.update(criterionAssessments).set(values).where(eq(criterionAssessments.id, cur.id));
  else await db.insert(criterionAssessments).values({ assessmentId, criterionCode: code, ...values });
  await log(assessmentId, code, 'criterion_updated', { fields: Object.keys(patch), patch }, userId);
}
