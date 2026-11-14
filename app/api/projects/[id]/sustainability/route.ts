import { NextResponse } from 'next/server';
import { handle, parseId, requireProject, requireTeam } from '@/lib/auth/team';
import { readProjectInputs } from '@/lib/sustainability/inputs';
import { saveProjectInputs } from '@/lib/sustainability/store';

/** Project-level sustainability inputs: location, NZEB threshold, climate hazards, pathway, focus. */
export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const project = await requireProject(teamId, parseId((await params).id));
  return NextResponse.json({ inputs: readProjectInputs(project.sustainability) });
});

export const PUT = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const project = await requireProject(teamId, parseId((await params).id));
  return NextResponse.json({ inputs: await saveProjectInputs(project.id, await req.json()) });
});
