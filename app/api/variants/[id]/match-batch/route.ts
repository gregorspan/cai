import { NextResponse } from 'next/server';
import { handle, parseId, requireTeam, requireVariant } from '@/lib/auth/team';
import { runMatchBatch } from '@/lib/match/batch';

export const maxDuration = 300;

/** Matches the next 5 unmatched materials and returns progress. The UI loops until done. */
export const POST = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { variant } = await requireVariant(teamId, parseId((await params).id));
  return NextResponse.json(await runMatchBatch(variant.id, variant.name, teamId));
});
