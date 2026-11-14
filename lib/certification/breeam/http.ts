import { HttpError, parseId, requireProject, requireTeam } from '@/lib/auth/team';
import { getEntitlements } from '@/lib/entitlements';
import { issueByCode } from './catalog';
import { findBreeam } from './service';

/** Team-scoped project + its BREEAM assessment. 404 when the project is not the team's. */
export async function breeamRoute(params: Promise<{ id: string }>, opts: { requireAssessment?: boolean } = {}) {
  const { user, teamId } = await requireTeam();
  const project = await requireProject(teamId, parseId((await params).id));
  const ent = await getEntitlements(teamId);
  const row = await findBreeam(project.id);
  if (opts.requireAssessment !== false && !row) throw new HttpError(404, 'No BREEAM Materials assessment for this project yet. Create one first.');
  return { user, teamId, project, ent, row };
}

/** Accepts "mat01" or "Mat 01". */
export function issueOf(code: string) {
  const i = issueByCode(decodeURIComponent(code));
  if (!i) throw new HttpError(404, `Unknown Materials issue ${code}`);
  return i;
}
