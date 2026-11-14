import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { teamMembers } from '@/lib/db/schema';
import { HttpError, parseId, requireProject, requireTeam } from '@/lib/auth/team';
import { getEntitlements } from '@/lib/entitlements';
import { findAssessment } from './service';
import { getScheme } from './catalogs';

/** Team-scoped project + its assessment for route handlers. 404 when the project is not the team's. */
export async function routeContext(params: Promise<{ id: string }>, opts: { requireAssessment?: boolean } = {}) {
  const { user, teamId } = await requireTeam();
  const project = await requireProject(teamId, parseId((await params).id));
  const ent = await getEntitlements(teamId);
  const row = await findAssessment(project.id);
  if (opts.requireAssessment !== false && !row) throw new HttpError(404, 'No certification assessment for this project yet. Create one first.');
  return { user, teamId, project, ent, row };
}

/** Only team owners can review evidence or record an official decision. */
export async function requireOwner(userId: number, teamId: number) {
  const [m] = await db.select({ role: teamMembers.role }).from(teamMembers).where(and(eq(teamMembers.userId, userId), eq(teamMembers.teamId, teamId)));
  if (m?.role !== 'owner') throw new HttpError(403, 'Only a team owner can review evidence or record an official decision.');
}

/** Validates request input; invalid input is a 400 with the first problem, not a 500. */
export function parseBody<S extends z.ZodTypeAny>(schema: S, data: unknown): z.output<S> {
  const r = schema.safeParse(data);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new HttpError(400, `Invalid input${i?.path.length ? ` at ${i.path.join('.')}` : ''}: ${i?.message ?? 'bad request'}`);
  }
  return r.data;
}

/** The criterion of the assessment's scheme, or 404. */
export function criterionOf(schemeId: string, code: string) {
  const c = getScheme(schemeId)?.criteria.find((x) => x.code === code);
  if (!c) throw new HttpError(404, `Criterion ${code} is not in this certification scheme.`);
  return c;
}
