import { NextResponse } from 'next/server';
import { handle, parseId, requireTeam, requireVariant } from '@/lib/auth/team';
import { getEntitlements } from '@/lib/entitlements';
import { assessLatest } from '@/lib/completeness/service';

/** Missing-data assessment of the latest version (#23): issues by priority plus the completeness summary. */
export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { variant } = await requireVariant(teamId, parseId((await params).id));
  const { allStages } = await getEntitlements(teamId);
  return NextResponse.json(await assessLatest(variant, allStages));
});
