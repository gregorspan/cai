import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { assessmentEvidence, EVIDENCE_TYPES } from '@/lib/db/schema';
import { handle, HttpError } from '@/lib/auth/team';
import { criterionOf, routeContext, parseBody } from '@/lib/certification/http';
import { listEvidence, loadAssessment, log, recordEvaluation } from '@/lib/certification/service';
import { EvidenceRejected, validateEvidenceFile } from '@/lib/certification/evidence';
import { extractEvidence } from '@/lib/certification/assistant';

export const maxDuration = 120;

/** Evidence of the project's assessment (metadata only; files are downloaded one by one). */
export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { row } = await routeContext(params);
  return NextResponse.json({ evidence: await listEvidence(row!.id) });
});

const fields = z.object({
  criterionCode: z.string().max(20),
  requirementId: z.string().max(60).nullable().optional(),
  evidenceType: z.enum(EVIDENCE_TYPES).default('document'),
  declaration: z.string().max(4000).nullable().optional(),
  extract: z.boolean().optional(),
});

/**
 * Adds evidence: multipart (file + fields) or JSON (structured declaration without a file).
 * A file is validated by size, extension and content signature, stored unchanged with its
 * SHA-256. With `extract=true`, values are extracted from a PDF by the LLM and stored as unverified.
 */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { user, project, ent, row } = await routeContext(params);
  const isForm = (req.headers.get('content-type') ?? '').includes('multipart/form-data');
  let file: File | null = null;
  let raw: Record<string, unknown>;
  if (isForm) {
    const form = await req.formData();
    const f = form.get('file');
    file = f instanceof File && f.size > 0 ? f : null;
    raw = {
      criterionCode: form.get('criterionCode'),
      requirementId: form.get('requirementId') || null,
      evidenceType: form.get('evidenceType') || 'document',
      declaration: form.get('declaration') || null,
      extract: form.get('extract') === 'true',
    };
  } else raw = await req.json();
  const input = parseBody(fields, raw);
  const criterion = criterionOf(row!.schemeId, input.criterionCode);
  if (input.requirementId && !criterion.requirements.some((r) => r.id === input.requirementId)) throw new HttpError(400, 'Unknown requirement for this criterion');
  if (!file && !(input.declaration ?? '').trim()) throw new HttpError(400, 'Attach a file or write a declaration');

  let validated: ReturnType<typeof validateEvidenceFile> | null = null;
  if (file) {
    try {
      validated = validateEvidenceFile(file.name, Buffer.from(await file.arrayBuffer()));
    } catch (e) {
      if (e instanceof EvidenceRejected) throw new HttpError(400, e.message);
      throw e;
    }
  }
  let extracted: Record<string, unknown> | null = null;
  if (input.extract && validated?.mimeType === 'application/pdf') {
    const req0 = criterion.requirements.find((r) => r.id === input.requirementId);
    try {
      extracted = await extractEvidence({ pdfBase64: validated.bytes.toString('base64'), criterion: `${criterion.code} ${criterion.name}`, requirement: req0?.label ?? criterion.summary });
    } catch (e) {
      extracted = { error: `Extraction failed: ${(e as Error).message}`, verified: false };
    }
  }
  const [ev] = await db
    .insert(assessmentEvidence)
    .values({
      assessmentId: row!.id,
      criterionCode: criterion.code,
      requirementId: input.requirementId ?? null,
      evidenceType: input.declaration && !validated ? (input.evidenceType === 'document' ? 'declaration' : input.evidenceType) : input.evidenceType,
      filename: validated?.filename ?? null,
      mimeType: validated?.mimeType ?? null,
      sizeBytes: validated?.sizeBytes ?? null,
      sha256: validated?.sha256 ?? null,
      data: validated?.bytes ?? null,
      extractedValues: extracted,
      declaration: input.declaration ?? null,
      uploadedBy: user.id,
    })
    .returning({ id: assessmentEvidence.id });
  await log(row!.id, criterion.code, 'evidence_added', { evidenceId: ev.id, requirementId: input.requirementId ?? null, filename: validated?.filename ?? null, sha256: validated?.sha256 ?? null, extracted: !!extracted }, user.id);
  await recordEvaluation(await loadAssessment(project, row!, ent.allStages), user.id);
  return NextResponse.json({ id: ev.id, extracted }, { status: 201 });
});
