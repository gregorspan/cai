import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handle, HttpError } from '@/lib/auth/team';
import { criterionOf, requireOwner, routeContext, parseBody } from '@/lib/certification/http';
import { historyOf, loadAssessment, recordEvaluation, updateCriterion } from '@/lib/certification/service';

type Params = { params: Promise<{ id: string; code: string }> };

/** One criterion: result, requirements, evidence, actions and its history. */
export const GET = handle(async (_req: Request, { params }: Params) => {
  const p = await params;
  const { project, ent, row } = await routeContext(Promise.resolve(p));
  criterionOf(row!.schemeId, p.code);
  const ctx = await loadAssessment(project, row!, ent.allStages);
  const result = ctx.assessment.results.find((r) => r.criterion.code === p.code)!;
  const history = (await historyOf(row!.id)).filter((h) => h.criterionCode === p.code || (h.event === 'evaluated' && (h.detail as { changed?: Record<string, unknown> }).changed?.[p.code]));
  return NextResponse.json({ result, actions: ctx.assessment.actions.filter((a) => a.criterionCode === p.code), history });
});

const mrp2Data = z.object({
  scopeConfirmed: z.boolean().optional(),
  hardscape: z.enum(['none_in_project', 'included', 'not_included']).optional(),
  scopeNote: z.string().max(2000).optional(),
  strategies: z.record(z.string().max(120), z.string().max(3000)).optional(),
});

const patchSchema = z
  .object({
    notApplicable: z.boolean().optional(),
    notApplicableReason: z.string().max(2000).nullable().optional(),
    selectedPathways: z.array(z.string().max(80)).max(20).optional(),
    declaredPoints: z.number().int().min(0).max(110).nullable().optional(),
    declaredNote: z.string().max(4000).nullable().optional(),
    expertReviewRequested: z.boolean().optional(),
    markedNotMet: z.boolean().optional(),
    officialPoints: z.number().int().min(0).max(110).nullable().optional(),
    officialReference: z.string().max(500).nullable().optional(),
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

/** Updates declarations, pathways, applicability, structured answers or the official result of a criterion. */
export const PATCH = handle(async (req: Request, { params }: Params) => {
  const p = await params;
  const { user, teamId, project, ent, row } = await routeContext(Promise.resolve(p));
  const criterion = criterionOf(row!.schemeId, p.code);
  const patch = parseBody(patchSchema, await req.json());
  if (patch.selectedPathways?.some((id) => !criterion.pathways.some((w) => w.id === id))) throw new HttpError(400, 'Unknown pathway for this criterion');
  if (criterion.type === 'prerequisite' && (patch.declaredPoints != null || patch.officialPoints != null)) throw new HttpError(400, 'Prerequisites carry no points');
  if (patch.notApplicable && !(patch.notApplicableReason ?? '').trim()) throw new HttpError(400, 'Say why the criterion does not apply');
  if (patch.markedNotMet !== undefined || patch.officialPoints !== undefined || patch.officialReference !== undefined) await requireOwner(user.id, teamId);
  if (patch.officialReference) {
    const ctx = await loadAssessment(project, row!, ent.allStages);
    const r = ctx.assessment.results.find((x) => x.criterion.code === p.code)!;
    if (!r.evidence.some((e) => e.evidenceType === 'official_decision' && e.verification !== 'rejected'))
      throw new HttpError(400, 'Upload the official certification decision as evidence before recording an official result.');
  }
  if (patch.data) {
    // MRp2 strategies are looked up by the current top-three hotspot keys, so answers for a
    // material that is no longer a hotspot cannot satisfy the check.
    patch.data =
      criterion.evaluator === 'embodied_carbon_quantify'
        ? parseBody(mrp2Data, patch.data)
        : parseBody(z.object({ notes: z.string().max(4000).optional() }).strict(), patch.data);
  }
  await updateCriterion(row!.id, p.code, patch, user.id);
  const ctx = await loadAssessment(project, row!, ent.allStages);
  await recordEvaluation(ctx, user.id);
  return NextResponse.json({ result: ctx.assessment.results.find((r) => r.criterion.code === p.code) });
});
