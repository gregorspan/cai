import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { assessmentEvidence, EVIDENCE_VERIFICATIONS } from '@/lib/db/schema';
import { handle, HttpError, parseId } from '@/lib/auth/team';
import { parseBody, requireOwner } from '@/lib/certification/http';
import { log } from '@/lib/certification/service';
import { breeamRoute } from '@/lib/certification/breeam/http';
import { loadBreeam, recordBreeamEvaluation } from '@/lib/certification/breeam/service';

type Params = { params: Promise<{ id: string; eid: string }> };

async function evidenceRow(assessmentId: number, eid: number) {
  const [e] = await db.select().from(assessmentEvidence).where(and(eq(assessmentEvidence.id, eid), eq(assessmentEvidence.assessmentId, assessmentId)));
  if (!e) throw new HttpError(404, 'Evidence not found');
  return e;
}

/** Downloads the original file (team only). */
export const GET = handle(async (_req: Request, { params }: Params) => {
  const p = await params;
  const { row } = await breeamRoute(Promise.resolve(p));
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

const patchSchema = z.object({ verification: z.enum(EVIDENCE_VERIFICATIONS), reviewNote: z.string().max(2000).nullable().optional() }).strict();

/** Team review of BREEAM evidence (owners only). This is not an assessor decision. */
export const PATCH = handle(async (req: Request, { params }: Params) => {
  const p = await params;
  const { user, teamId, project, ent, row } = await breeamRoute(Promise.resolve(p));
  const e = await evidenceRow(row!.id, parseId(p.eid));
  const patch = parseBody(patchSchema, await req.json());
  if (patch.verification !== 'needs_review') await requireOwner(user.id, teamId);
  await db.update(assessmentEvidence).set({ ...patch, reviewerId: user.id, reviewedAt: new Date(), updatedAt: new Date() }).where(eq(assessmentEvidence.id, e.id));
  await log(row!.id, e.criterionCode, 'evidence_reviewed', { evidenceId: e.id, ...patch }, user.id);
  await recordBreeamEvaluation(await loadBreeam(project, row!, ent.allStages), user.id);
  return NextResponse.json({ ok: true });
});
