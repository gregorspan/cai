import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { certificationActions } from '@/lib/db/schema';
import { handle } from '@/lib/auth/team';
import { routeContext, parseBody } from '@/lib/certification/http';
import { loadAssessment, log } from '@/lib/certification/service';

export const maxDuration = 60;

/** Recommended actions with their stored state. */
export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { project, ent, row } = await routeContext(params);
  const ctx = await loadAssessment(project, row!, ent.allStages);
  return NextResponse.json({ actions: ctx.assessment.actions.map((a) => ({ ...a, state: ctx.actionStates.get(a.key)?.status ?? 'open' })) });
});

const schema = z.object({ key: z.string().min(1).max(120), status: z.enum(['open', 'done', 'dismissed']), note: z.string().max(1000).nullable().optional() });

/** Marks an action done, dismissed or open again. Completing an action does not mean the requirement is met. */
export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { user, row } = await routeContext(params);
  const { key, status, note } = parseBody(schema, await req.json());
  await db
    .insert(certificationActions)
    .values({ assessmentId: row!.id, actionKey: key, status, note: note ?? null, updatedBy: user.id })
    .onConflictDoUpdate({ target: [certificationActions.assessmentId, certificationActions.actionKey], set: { status, note: note ?? null, updatedBy: user.id, updatedAt: new Date() } });
  await log(row!.id, key.split(':')[0] ?? null, 'action_updated', { key, status, note: note ?? null }, user.id);
  return NextResponse.json({ ok: true });
});
