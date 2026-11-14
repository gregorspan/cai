import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { certificationAssessments, variants } from '@/lib/db/schema';
import { handle, HttpError } from '@/lib/auth/team';
import { routeContext, parseBody } from '@/lib/certification/http';
import { ensureAssessment, loadAssessment, log, recordEvaluation } from '@/lib/certification/service';
import { getScheme } from '@/lib/certification/catalogs';

export const maxDuration = 60;

/** The project's readiness assessment: scheme, criterion results, point totals, forecast, prerequisites and actions. */
export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { project, ent, row } = await routeContext(params);
  const ctx = await loadAssessment(project, row!, ent.allStages);
  return NextResponse.json({ assessment: ctx.assessment, settings: ctx.row, variants: ctx.variants, actionStates: Object.fromEntries(ctx.actionStates) });
});

const createSchema = z.object({ schemeId: z.string().max(40).optional() });

/** Creates the assessment (idempotent). */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { user, project, ent } = await routeContext(params, { requireAssessment: false });
  const { schemeId } = parseBody(createSchema, await req.json().catch(() => ({})));
  const row = await ensureAssessment(project, user.id, schemeId);
  const ctx = await loadAssessment(project, row, ent.allStages);
  await recordEvaluation(ctx, user.id);
  return NextResponse.json({ id: row.id }, { status: 201 });
});

const patchSchema = z.object({
  targetLevel: z.string().max(20).nullable().optional(),
  designVariantId: z.number().int().positive().nullable().optional(),
  baselineVariantId: z.number().int().positive().nullable().optional(),
  isDemo: z.boolean().optional(),
});

/** Target level, design and baseline variants, demo flag. */
export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { user, project, ent, row } = await routeContext(params);
  const patch = parseBody(patchSchema, await req.json());
  const scheme = getScheme(row!.schemeId)!;
  if (patch.targetLevel && !scheme.levels.some((l) => l.key === patch.targetLevel)) throw new HttpError(400, 'Unknown certification level');
  for (const vid of [patch.designVariantId, patch.baselineVariantId]) {
    if (vid == null) continue;
    const [v] = await db.select({ id: variants.id }).from(variants).where(and(eq(variants.id, vid), eq(variants.projectId, project.id)));
    if (!v) throw new HttpError(400, 'The variant is not part of this project');
  }
  const [updated] = await db.update(certificationAssessments).set({ ...patch, updatedAt: new Date() }).where(eq(certificationAssessments.id, row!.id)).returning();
  await log(row!.id, null, 'settings_updated', patch, user.id);
  const ctx = await loadAssessment(project, updated, ent.allStages);
  await recordEvaluation(ctx, user.id);
  return NextResponse.json({ ok: true });
});
