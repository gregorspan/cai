import { NextResponse } from 'next/server';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { assessmentEvidence, certificationAssessments } from '@/lib/db/schema';
import { handle, HttpError } from '@/lib/auth/team';
import { parseBody } from '@/lib/certification/http';
import { log } from '@/lib/certification/service';
import { EvidenceRejected, validateEvidenceFile } from '@/lib/certification/evidence';
import { breeamRoute, issueOf } from '@/lib/certification/breeam/http';
import { linkableEvidence, listBreeamEvidence, loadBreeam, recordBreeamEvaluation } from '@/lib/certification/breeam/service';

export const maxDuration = 60;

/** Evidence of the BREEAM assessment, plus evidence of the project's other assessments that can be linked. */
export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { project, row } = await breeamRoute(params);
  return NextResponse.json({ evidence: await listBreeamEvidence(row!.id), linkable: await linkableEvidence(project.id, row!.id) });
});

const fields = z.object({
  issueCode: z.string().max(20),
  slotId: z.string().max(60).nullable().optional(),
  declaration: z.string().max(4000).nullable().optional(),
  /** Evidence id from another assessment of the same project (e.g. LEED) to reuse without re-uploading */
  linkEvidenceId: z.number().int().positive().optional(),
});

/**
 * Adds evidence: multipart upload (file + fields), JSON declaration, or a link to evidence of the
 * project's LEED assessment. A linked file is the same bytes and SHA-256 recorded under this
 * assessment, so the two assessments stay independent (own review state, own history).
 */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { user, project, ent, row } = await breeamRoute(params);
  const isForm = (req.headers.get('content-type') ?? '').includes('multipart/form-data');
  let file: File | null = null;
  let raw: Record<string, unknown>;
  if (isForm) {
    const form = await req.formData();
    const f = form.get('file');
    file = f instanceof File && f.size > 0 ? f : null;
    raw = { issueCode: form.get('issueCode'), slotId: form.get('slotId') || null, declaration: form.get('declaration') || null };
  } else raw = await req.json();
  const input = parseBody(fields, raw);
  const issue = issueOf(input.issueCode);
  if (input.slotId && !issue.evidence.some((s) => s.id === input.slotId)) throw new HttpError(400, 'Unknown evidence slot for this issue');

  let values: typeof assessmentEvidence.$inferInsert;
  if (input.linkEvidenceId) {
    const projectAssessments = (await db.select({ id: certificationAssessments.id }).from(certificationAssessments).where(eq(certificationAssessments.projectId, project.id))).map((a) => a.id);
    const [src] = await db
      .select()
      .from(assessmentEvidence)
      .where(and(eq(assessmentEvidence.id, input.linkEvidenceId), inArray(assessmentEvidence.assessmentId, projectAssessments.length ? projectAssessments : [-1])));
    if (!src || src.assessmentId === row!.id || !src.data) throw new HttpError(404, 'Evidence to link not found in this project');
    values = {
      assessmentId: row!.id,
      criterionCode: issue.code,
      requirementId: input.slotId ?? null,
      evidenceType: 'document',
      filename: src.filename,
      mimeType: src.mimeType,
      sizeBytes: src.sizeBytes,
      sha256: src.sha256,
      data: src.data,
      extractedValues: { linkedFrom: { assessmentId: src.assessmentId, evidenceId: src.id, criterionCode: src.criterionCode } },
      declaration: input.declaration ?? null,
      uploadedBy: user.id,
    };
  } else {
    if (!file && !(input.declaration ?? '').trim()) throw new HttpError(400, 'Attach a file or write a declaration');
    let v: ReturnType<typeof validateEvidenceFile> | null = null;
    if (file) {
      try {
        v = validateEvidenceFile(file.name, Buffer.from(await file.arrayBuffer()));
      } catch (e) {
        if (e instanceof EvidenceRejected) throw new HttpError(400, e.message);
        throw e;
      }
    }
    values = {
      assessmentId: row!.id,
      criterionCode: issue.code,
      requirementId: input.slotId ?? null,
      evidenceType: v ? 'document' : 'declaration',
      filename: v?.filename ?? null,
      mimeType: v?.mimeType ?? null,
      sizeBytes: v?.sizeBytes ?? null,
      sha256: v?.sha256 ?? null,
      data: v?.bytes ?? null,
      declaration: input.declaration ?? null,
      uploadedBy: user.id,
    };
  }
  const [ev] = await db.insert(assessmentEvidence).values(values).returning({ id: assessmentEvidence.id });
  await log(row!.id, issue.code, 'evidence_added', { evidenceId: ev.id, slotId: input.slotId ?? null, filename: values.filename ?? null, sha256: values.sha256 ?? null, linkedFrom: input.linkEvidenceId ?? null }, user.id);
  await recordBreeamEvaluation(await loadBreeam(project, row!, ent.allStages), user.id);
  return NextResponse.json({ id: ev.id }, { status: 201 });
});
