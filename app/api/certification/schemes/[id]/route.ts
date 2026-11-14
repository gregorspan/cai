import { NextResponse } from 'next/server';
import { handle, HttpError, requireTeam } from '@/lib/auth/team';
import { getScheme } from '@/lib/certification/catalogs';

/** The scorecard of a scheme: categories, criteria (codes, points, pathways, sources), levels, MPRs and known gaps. */
export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  await requireTeam();
  const scheme = getScheme((await params).id);
  if (!scheme) throw new HttpError(404, 'Scheme not available');
  return NextResponse.json({ scheme });
});
