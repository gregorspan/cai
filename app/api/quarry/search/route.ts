import { NextResponse } from 'next/server';
import { handle, HttpError, requireTeam } from '@/lib/auth/team';
import { getProduct, QuarryUnavailableError, searchProducts } from '@/lib/quarry/client';
import { summarizeCandidate } from '@/lib/quarry/normalize';
import { cacheCandidateSummary, searchCachedEpds } from '@/lib/epd/store';
import { fetchSoda4lcaEpd, searchProcesses, Soda4lcaUnavailableError, soda4lcaConfigured } from '@/lib/epd/soda4lca';
import { summarizeSoda4lcaCandidate } from '@/lib/epd/soda4lca-normalize';

export const maxDuration = 60;

async function soda4lcaItems(q: string) {
  const hits = await searchProcesses(q, 8);
  const items = await Promise.all(
    hits.map(async (h) => {
      try {
        const n = await fetchSoda4lcaEpd(h.uuid, h.version);
        // `id` is what the client sends back: "<uuid>:<version>" (= epds.external_id).
        return n ? { source: 'soda4lca' as const, ...summarizeSoda4lcaCandidate(n, h), id: n.epd.externalId } : null;
      } catch (e) {
        if (e instanceof Soda4lcaUnavailableError) throw e;
        return null;
      }
    })
  );
  return items.filter((x) => x !== null && x.stages.length > 0);
}

/**
 * Search box for "change EPD": live Quarry, then soda4LCA (when Quarry is offline or
 * finds nothing and SODA4LCA_BASE_URL is set), then the EPD cache when Quarry is offline.
 */
export const GET = handle(async (req: Request) => {
  const { teamId } = await requireTeam();
  const q = new URL(req.url).searchParams.get('q')?.trim() ?? '';
  if (q.length < 2) throw new HttpError(400, 'Type at least 2 characters');

  let offline = false;
  let noStrongMatch = false;
  try {
    const res = await searchProducts({ q, limit: 8, document_type: 'epd' });
    noStrongMatch = !!res.no_strong_match;
    const items = (
      await Promise.all(
        res.items.map(async (i) => {
          try {
            return { source: 'quarry' as const, ...summarizeCandidate(await getProduct(i.id)) };
          } catch {
            return null;
          }
        })
      )
    ).filter((x) => x !== null && x.stages.length > 0);
    if (items.length) return NextResponse.json({ offline: false, noStrongMatch, fallback: null, items });
  } catch (e) {
    if (!(e instanceof QuarryUnavailableError)) throw e;
    offline = true;
  }

  let soda4lcaError: string | null = null;
  if (soda4lcaConfigured()) {
    try {
      const items = await soda4lcaItems(q);
      if (items.length) return NextResponse.json({ offline, noStrongMatch, fallback: 'soda4lca', items });
    } catch (e) {
      if (!(e instanceof Soda4lcaUnavailableError)) throw e;
      soda4lcaError = e.message;
    }
  }

  if (!offline) return NextResponse.json({ offline: false, noStrongMatch, fallback: null, soda4lcaError, items: [] });
  const cached = await searchCachedEpds(q, teamId);
  return NextResponse.json({
    offline: true,
    fallback: 'cache',
    soda4lcaError,
    items: cached.map((c) => ({ source: 'cache' as const, epdId: c.id, ...cacheCandidateSummary(c) })),
  });
});
