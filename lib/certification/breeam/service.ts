/**
 * Database side of BREEAM Materials Intelligence. Reuses the Certification Intelligence tables
 * (no migration): one `certification_assessments` row per project with scheme id
 * BREEAM_SCHEME_ID, one `criterion_assessments` row per Materials issue (code "Mat 01"…) plus
 * one row "CONTEXT" for the project BREEAM context, evidence in `assessment_evidence`
 * (criterion_code = issue code, requirement_id = evidence slot), and the append-only
 * `assessment_history`. LEED and BREEAM assessments of one project stay independent.
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { assessmentEvidence, assessmentHistory, certificationAssessments, criterionAssessments, variants, type CertificationAssessmentRow, type Project } from '@/lib/db/schema';
import { computeForVariant } from '@/lib/variants/calc';
import { todayIso } from '@/lib/epd/quality';
import { HttpError } from '@/lib/auth/team';
import { log } from '../service';
import { BREEAM_CATALOG_VERSION, BREEAM_SCHEME_ID, ISSUES } from './catalog';
import { evaluateMaterials, type BreeamInput, type BreeamOverview, type DesignInput, type IssueState } from './evaluate';
import type { EpdMeta } from './mat02';
import { emptyContext, TARGET_RATINGS, type BreeamContext, type BreeamEvidence, type TargetRating } from './types';

export const CONTEXT_CODE = 'CONTEXT';
export const breeamHref = (projectId: number) => `/projects/${projectId}/certification?scheme=breeam`;

export async function findBreeam(projectId: number) {
  const [row] = await db
    .select()
    .from(certificationAssessments)
    .where(and(eq(certificationAssessments.projectId, projectId), eq(certificationAssessments.schemeId, BREEAM_SCHEME_ID)));
  return row ?? null;
}

export async function ensureBreeam(project: Project, userId: number): Promise<CertificationAssessmentRow> {
  const existing = await findBreeam(project.id);
  if (existing) return existing;
  const [first] = await db.select({ id: variants.id }).from(variants).where(and(eq(variants.projectId, project.id), eq(variants.status, 'ready'))).orderBy(variants.id).limit(1);
  const [row] = await db
    .insert(certificationAssessments)
    .values({ projectId: project.id, schemeId: BREEAM_SCHEME_ID, catalogVersion: BREEAM_CATALOG_VERSION, designVariantId: first?.id ?? null, createdBy: userId })
    .onConflictDoNothing()
    .returning();
  const out = row ?? (await findBreeam(project.id));
  if (!out) throw new HttpError(500, 'Could not create the BREEAM assessment.');
  if (row) await log(out.id, null, 'created', { schemeId: BREEAM_SCHEME_ID, catalogVersion: BREEAM_CATALOG_VERSION }, userId, BREEAM_CATALOG_VERSION);
  return out;
}

export async function loadStates(assessmentId: number) {
  const rows = await db.select().from(criterionAssessments).where(eq(criterionAssessments.assessmentId, assessmentId));
  const states = new Map<string, IssueState>();
  let context = emptyContext();
  for (const r of rows) {
    if (r.criterionCode === CONTEXT_CODE) context = { ...context, ...((r.data as Partial<BreeamContext>) ?? {}) };
    else states.set(r.criterionCode, { notApplicable: r.notApplicable, notApplicableReason: r.notApplicableReason, expertReviewRequested: r.expertReviewRequested, data: (r.data as Record<string, unknown>) ?? {} });
  }
  return { states, context };
}

export async function listBreeamEvidence(assessmentId: number) {
  return db
    .select({
      id: assessmentEvidence.id,
      criterionCode: assessmentEvidence.criterionCode,
      requirementId: assessmentEvidence.requirementId,
      evidenceType: assessmentEvidence.evidenceType,
      filename: assessmentEvidence.filename,
      sizeBytes: assessmentEvidence.sizeBytes,
      sha256: assessmentEvidence.sha256,
      declaration: assessmentEvidence.declaration,
      verification: assessmentEvidence.verification,
      reviewNote: assessmentEvidence.reviewNote,
      extractedValues: assessmentEvidence.extractedValues,
      createdAt: assessmentEvidence.createdAt,
    })
    .from(assessmentEvidence)
    .where(eq(assessmentEvidence.assessmentId, assessmentId))
    .orderBy(desc(assessmentEvidence.createdAt));
}

async function designOf(projectId: number, variantId: number | null, allStages: boolean) {
  if (!variantId) return { design: null as DesignInput, epdMeta: new Map<number, EpdMeta>() };
  const [v] = await db.select().from(variants).where(and(eq(variants.id, variantId), eq(variants.projectId, projectId)));
  if (!v || v.status !== 'ready') return { design: null as DesignInput, epdMeta: new Map<number, EpdMeta>() };
  const { result, data } = await computeForVariant(v.id, { allStages });
  const epdMeta = new Map<number, EpdMeta>(
    [...data.epds.values()].map((e) => [e.id, { id: e.id, scheme: e.scheme, standard: e.standard, publicationDate: e.publicationDate, category: e.category, source: e.source }])
  );
  return { design: { variantId: v.id, variantName: v.name, result } as DesignInput, epdMeta };
}

export type BreeamContextData = {
  row: CertificationAssessmentRow;
  overview: BreeamOverview;
  variants: { id: number; name: string }[];
};

/** Loads and evaluates. `designOverride` evaluates another variant without storing anything (what-if). */
export async function loadBreeam(project: Project, row: CertificationAssessmentRow, allStages: boolean, designOverride?: number): Promise<BreeamContextData> {
  const [{ states, context }, ev, vs] = await Promise.all([
    loadStates(row.id),
    listBreeamEvidence(row.id),
    db.select({ id: variants.id, name: variants.name }).from(variants).where(and(eq(variants.projectId, project.id), eq(variants.status, 'ready'))).orderBy(variants.id),
  ]);
  const designId = designOverride ?? row.designVariantId;
  const [d, base] = await Promise.all([designOf(project.id, designId, allStages), designOf(project.id, row.baselineVariantId, allStages)]);
  const evidence: BreeamEvidence[] = ev.map((e) => ({
    id: e.id,
    issueCode: e.criterionCode,
    slotId: e.requirementId,
    evidenceType: e.evidenceType,
    filename: e.filename,
    verification: e.verification,
    declaration: e.declaration,
    sha256: e.sha256,
    createdAt: e.createdAt.toISOString(),
  }));
  const input: BreeamInput = {
    projectId: project.id,
    context,
    targetRating: (TARGET_RATINGS as readonly string[]).includes(row.targetLevel ?? '') ? (row.targetLevel as TargetRating) : null,
    states,
    evidence,
    design: d.design,
    baseline: base.design,
    epdMeta: d.epdMeta,
    variantCount: vs.length,
    allStages,
    today: todayIso(),
  };
  return { row, overview: evaluateMaterials(input), variants: vs };
}

/** Appends an "evaluated" history entry when any issue's readiness changed (append-only). */
export async function recordBreeamEvaluation(ctx: BreeamContextData, userId: number | null) {
  const [last] = await db
    .select()
    .from(assessmentHistory)
    .where(and(eq(assessmentHistory.assessmentId, ctx.row.id), eq(assessmentHistory.event, 'evaluated')))
    .orderBy(desc(assessmentHistory.createdAt), desc(assessmentHistory.id))
    .limit(1);
  const prev = ((last?.detail as { statuses?: Record<string, string> } | undefined)?.statuses ?? {}) as Record<string, string>;
  const statuses = Object.fromEntries(ctx.overview.issues.map((i) => [i.issueCode, `${i.dataReadiness}/${i.evidenceReadiness}`]));
  const changed = Object.entries(statuses).filter(([k, s]) => prev[k] !== s);
  if (!changed.length && last) return;
  await log(
    ctx.row.id,
    null,
    'evaluated',
    {
      statuses,
      changed: Object.fromEntries(changed.map(([k, s]) => [k, { from: prev[k] ?? null, to: s }])),
      designVariantId: ctx.row.designVariantId,
      baselineVariantId: ctx.row.baselineVariantId,
      officialCredits: null,
      ruleStatus: 'RULE_NOT_VERIFIED',
    },
    userId,
    BREEAM_CATALOG_VERSION
  );
  if (ctx.row.catalogVersion !== BREEAM_CATALOG_VERSION)
    await db.update(certificationAssessments).set({ catalogVersion: BREEAM_CATALOG_VERSION, updatedAt: new Date() }).where(eq(certificationAssessments.id, ctx.row.id));
}

/** Upserts issue (or context) state; `data` is merged. */
export async function updateIssue(
  assessmentId: number,
  code: string,
  patch: { notApplicable?: boolean; notApplicableReason?: string | null; expertReviewRequested?: boolean; data?: Record<string, unknown> },
  userId: number
) {
  if (code !== CONTEXT_CODE && !ISSUES.some((i) => i.code === code)) throw new HttpError(404, `Unknown Materials issue ${code}`);
  const [cur] = await db.select().from(criterionAssessments).where(and(eq(criterionAssessments.assessmentId, assessmentId), eq(criterionAssessments.criterionCode, code)));
  const values = {
    ...patch,
    ...(patch.data ? { data: { ...((cur?.data as Record<string, unknown>) ?? {}), ...patch.data } } : {}),
    updatedBy: userId,
    updatedAt: new Date(),
  };
  if (cur) await db.update(criterionAssessments).set(values).where(eq(criterionAssessments.id, cur.id));
  else await db.insert(criterionAssessments).values({ assessmentId, criterionCode: code, ...values });
  await log(assessmentId, code, code === CONTEXT_CODE ? 'context_updated' : 'issue_updated', { fields: Object.keys(patch), patch }, userId, BREEAM_CATALOG_VERSION);
}

/** Evidence of other assessments of the same project (e.g. LEED) that can be linked without re-uploading. */
export async function linkableEvidence(projectId: number, excludeAssessmentId: number) {
  const others = await db.select({ id: certificationAssessments.id, schemeId: certificationAssessments.schemeId }).from(certificationAssessments).where(eq(certificationAssessments.projectId, projectId));
  const ids = others.filter((o) => o.id !== excludeAssessmentId).map((o) => o.id);
  if (!ids.length) return [];
  const rows = await db
    .select({ id: assessmentEvidence.id, assessmentId: assessmentEvidence.assessmentId, criterionCode: assessmentEvidence.criterionCode, filename: assessmentEvidence.filename, sha256: assessmentEvidence.sha256 })
    .from(assessmentEvidence)
    .where(inArray(assessmentEvidence.assessmentId, ids));
  const scheme = new Map(others.map((o) => [o.id, o.schemeId]));
  return rows.filter((r) => r.filename).map((r) => ({ ...r, schemeId: scheme.get(r.assessmentId) ?? '' }));
}

export async function historyOfBreeam(assessmentId: number, limit = 100) {
  return db.select().from(assessmentHistory).where(eq(assessmentHistory.assessmentId, assessmentId)).orderBy(desc(assessmentHistory.createdAt), desc(assessmentHistory.id)).limit(limit);
}

