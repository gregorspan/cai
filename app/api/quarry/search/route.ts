import { NextResponse } from 'next/server';
import { handle, HttpError, requireTeam } from '@/lib/auth/team';
import { getProduct, QuarryUnavailableError, searchProducts } from '@/lib/quarry/client';
import { summarizeCandidate } from '@/lib/quarry/normalize';
import { cacheCandidateSummary, searchCachedEpds } from '@/lib/epd/store';

export const maxDuration = 60;

/** Search box for "change EPD": live Quarry, or the EPD cache when Quarry is offline. */
export const GET = handle(async (req: Request) => {
  const { teamId } = await requireTeam();
  const q = new URL(req.url).searchParams.get('q')?.trim() ?? '';
  if (q.length < 2) throw new HttpError(400, 'Type at least 2 characters');
  try {
    const res = await searchProducts({ q, limit: 8, document_type: 'epd' });
    const items = await Promise.all(
      res.items.map(async (i) => {
        try {
          return { source: 'quarry' as const, ...summarizeCandidate(await getProduct(i.id)) };
        } catch {
          return null;
        }
      })
    );
    return NextResponse.json({ offline: false, noStrongMatch: !!res.no_strong_match, items: items.filter((x) => x && x.stages.length) });
  } catch (e) {
    if (!(e instanceof QuarryUnavailableError)) throw e;
    const cached = await searchCachedEpds(q, teamId);
    return NextResponse.json({ offline: true, items: cached.map((c) => ({ source: 'cache' as const, epdId: c.id, ...cacheCandidateSummary(c) })) });
  }
});
