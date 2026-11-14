import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { certificationAssessments, variants } from '@/lib/db/schema';
import { handle, HttpError } from '@/lib/auth/team';
import { parseBody } from '@/lib/certification/http';
import { log } from '@/lib/certification/service';
import { breeamRoute } from '@/lib/certification/breeam/http';
import { CONTEXT_CODE, ensureBreeam, loadBreeam, recordBreeamEvaluation, updateIssue } from '@/lib/certification/breeam/service';
import { scenarioDiff } from '@/lib/certification/breeam/evaluate';
import { DESIGN_STAGES, FIT_OUT_TYPES, TARGET_RATINGS } from '@/lib/certification/breeam/types';

export const maxDuration = 60;

/**
 * BREEAM Materials overview. `?variant=<id>` evaluates another variant as the design without
 * storing anything (what-if) and returns what changes.
 */
export const GET = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { project, ent, row } = await breeamRoute(params);
  const v = new URL(req.url).searchParams.get('variant');
  const ctx = await loadBreeam(project, row!, ent.allStages);
  if (!v) return NextResponse.json({ overview: ctx.overview, variants: ctx.variants });
  const what = await loadBreeam(project, row!, ent.allStages, Number(v));
  if (!what.overview.design) throw new HttpError(400, 'That variant is not a calculated variant of this project.');
  return NextResponse.json({ overview: what.overview, baseline: ctx.overview.design, changes: scenarioDiff(ctx.overview, what.overview) });
});

/** Creates the assessment (idempotent). */
export const POST = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { user, project, ent } = await breeamRoute(params, { requireAssessment: false });
  const row = await ensureBreeam(project, user.id);
  await recordBreeamEvaluation(await loadBreeam(project, row, ent.allStages), user.id);
  return NextResponse.json({ id: row.id }, { status: 201 });
});

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use YYYY-MM-DD');
const patchSchema = z
  .object({
    targetRating: z.enum(TARGET_RATINGS).nullable().optional(),
    designVariantId: z.number().int().positive().nullable().optional(),
    baselineVariantId: z.number().int().positive().nullable().optional(),
    isDemo: z.boolean().optional(),
    context: z
      .object({
        country: z.string().max(60).nullable().optional(),
        buildingType: z.string().max(100).nullable().optional(),
        fitOut: z.enum(FIT_OUT_TYPES).nullable().optional(),
        assessmentType: z.string().max(100).nullable().optional(),
        stage: z.enum(DESIGN_STAGES.map((s) => s.key) as [string, ...string[]]).nullable().optional(),
        giaM2: z.number().positive().max(10_000_000).nullable().optional(),
        giaSource: z.string().max(300).nullable().optional(),
        specificationDate: iso.nullable().optional(),
        researchMode: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

/** Target rating (aspiration only), design/comparison variants, demo flag and project BREEAM context. */
export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { user, project, ent, row } = await breeamRoute(params);
  const { context, targetRating, ...rest } = parseBody(patchSchema, await req.json());
  for (const vid of [rest.designVariantId, rest.baselineVariantId]) {
    if (vid == null) continue;
    const [v] = await db.select({ id: variants.id }).from(variants).where(and(eq(variants.id, vid), eq(variants.projectId, project.id)));
    if (!v) throw new HttpError(400, 'The variant is not part of this project');
  }
  const settings = { ...rest, ...(targetRating !== undefined ? { targetLevel: targetRating } : {}) };
  let updated = row!;
  if (Object.keys(settings).length) {
    [updated] = await db.update(certificationAssessments).set({ ...settings, updatedAt: new Date() }).where(eq(certificationAssessments.id, row!.id)).returning();
    await log(row!.id, null, 'settings_updated', settings, user.id);
  }
  if (context) await updateIssue(row!.id, CONTEXT_CODE, { data: context }, user.id);
  await recordBreeamEvaluation(await loadBreeam(project, updated, ent.allStages), user.id);
  return NextResponse.json({ ok: true });
});
