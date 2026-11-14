import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { variants } from '@/lib/db/schema';
import { handle, HttpError } from '@/lib/auth/team';
import { routeContext, parseBody } from '@/lib/certification/http';
import { loadAssessment } from '@/lib/certification/service';
import { scenarioImpact } from '@/lib/certification/assessment';

export const maxDuration = 120;

const schema = z.object({ variantId: z.number().int().positive() });

/**
 * What-if: evaluates another ready variant of the project as the design and returns which
 * criteria would change. Nothing is stored; the current assessment is unchanged.
 */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { project, ent, row } = await routeContext(params);
  const { variantId } = parseBody(schema, await req.json());
  const [v] = await db.select({ id: variants.id, status: variants.status }).from(variants).where(and(eq(variants.id, variantId), eq(variants.projectId, project.id)));
  if (!v) throw new HttpError(404, 'Variant not found in this project');
  if (v.status !== 'ready') throw new HttpError(409, 'Finish matching this variant first');
  const before = await loadAssessment(project, row!, ent.allStages);
  const after = await loadAssessment(project, row!, ent.allStages, variantId);
  return NextResponse.json({ impact: scenarioImpact(before.assessment, after.assessment) });
});
