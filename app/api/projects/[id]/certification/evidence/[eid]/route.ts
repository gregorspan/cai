import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { assessmentEvidence, EVIDENCE_VERIFICATIONS } from '@/lib/db/schema';
import { handle, HttpError, parseId } from '@/lib/auth/team';
import { requireOwner, routeContext, parseBody } from '@/lib/certification/http';
import { loadAssessment, log, recordEvaluation } from '@/lib/certification/service';

type Params = { params: Promise<{ id: string; eid: string }> };

async function evidenceRow(assessmentId: number, eid: number) {
  const [e] = await db.select().from(assessmentEvidence).where(and(eq(assessmentEvidence.id, eid), eq(assessmentEvidence.assessmentId, assessmentId)));
  if (!e) throw new HttpError(404, 'Evidence not found');
  return e;
}

/** Downloads the original file (team only). */
export const GET = handle(async (_req: Request, { params }: Params) => {
  const p = await params;
  const { row } = await routeContext(Promise.resolve(p));
  const e = await evidenceRow(row!.id, parseId(p.eid));
  if (!e.data) throw new HttpError(404, 'This evidence has no file');
  return new Response(new Uint8Array(e.data), {
    headers: {
      'content-type': e.mimeType ?? 'application/octet-stream',
      'content-disposition': `attachment; filename="${(e.filename ?? 'evidence').replace(/[^\w.\- ]/g, '_')}"`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    },
  });
});

const patchSchema = z
  .object({
    verification: z.enum(EVIDENCE_VERIFICATIONS).optional(),
    reviewNote: z.string().max(2000).nullable().optional(),
    /** Corrected values (replace the AI-extracted ones; stay unverified until accepted) */
    extractedValues: z.record(z.string(), z.unknown()).nullable().optional(),
    sourcePage: z.number().int().min(1).nullable().optional(),
  })
  .strict();

/** Review (owners only) or correction of extracted values. The original file is never changed. */
export const PATCH = handle(async (req: Request, { params }: Params) => {
  const p = await params;
  const { user, teamId, project, ent, row } = await routeContext(Promise.resolve(p));
  const e = await evidenceRow(row!.id, parseId(p.eid));
  const patch = parseBody(patchSchema, await req.json());
  if (patch.verification && patch.verification !== 'needs_review') await requireOwner(user.id, teamId);
  const review = patch.verification && patch.verification !== 'needs_review' ? { reviewerId: user.id, reviewedAt: new Date() } : {};
  await db
    .update(assessmentEvidence)
    .set({ ...patch, ...review, ...(patch.extractedValues ? { extractedValues: { ...patch.extractedValues, correctedBy: user.id, verified: false } } : {}), updatedAt: new Date() })
    .where(eq(assessmentEvidence.id, e.id));
  await log(row!.id, e.criterionCode, patch.verification ? 'evidence_reviewed' : 'evidence_corrected', { evidenceId: e.id, ...patch }, user.id);
  await recordEvaluation(await loadAssessment(project, row!, ent.allStages), user.id);
  return NextResponse.json({ ok: true });
});
