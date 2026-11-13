/**
 * Wiring for the EPD refresh (#20): which cached EPDs to refresh, how each registry is asked
 * again, and the DB storage. The rules themselves are in lib/epd/knowledge-base.ts.
 */
import { and, asc, eq, inArray, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { epds, type EpdSource } from '@/lib/db/schema';
import { getProduct } from '@/lib/quarry/client';
import { normalizeQuarryProduct } from '@/lib/quarry/normalize';
import { fetchSoda4lcaEpd, parseSoda4lcaExternalId, soda4lcaConfigured } from './soda4lca';
import {
  REFRESHABLE_SOURCES,
  refreshEpds,
  type EpdContent,
  type RefreshFetcher,
  type RefreshOptions,
  type RefreshReport,
  type RefreshTarget,
} from './knowledge-base';
import { dbVersionStore } from './store';

type Normalized = { epd: Omit<EpdContent['epd'], 'rawFormat'>; stages: EpdContent['stages']; split: EpdContent['split'] };

const toContent = (n: Normalized): EpdContent => ({ epd: n.epd, stages: n.stages, split: n.split, stagePages: {} });

/** Asks the EPD's registry again: Quarry by product id, soda4LCA by dataset UUID and version. */
export const registryFetcher: RefreshFetcher = async (t) => {
  if (t.source === 'quarry') {
    const productId = Number(t.externalId.split(':')[0]);
    if (!Number.isInteger(productId)) return { status: 'unavailable', reason: `not a Quarry id: ${t.externalId}` };
    const n = normalizeQuarryProduct(await getProduct(productId));
    return n ? { status: 'ok', content: toContent(n) } : { status: 'unavailable', reason: 'Quarry product has no GWP data any more' };
  }
  if (t.source === 'soda4lca') {
    if (!soda4lcaConfigured()) return { status: 'unavailable', reason: 'SODA4LCA_BASE_URL is not set' };
    const { uuid, version } = parseSoda4lcaExternalId(t.externalId);
    try {
      const n = await fetchSoda4lcaEpd(uuid, version);
      return n ? { status: 'ok', content: toContent(n) } : { status: 'unavailable', reason: 'dataset has no GWP data' };
    } catch (e) {
      if ((e as { notFound?: boolean }).notFound) return { status: 'unavailable', reason: 'dataset not found on the node' };
      throw e;
    }
  }
  return { status: 'unavailable', reason: `${t.source} has no registry` };
};

export type RefreshSelection = { sources?: EpdSource[]; ids?: number[] };

/** Cached shared EPDs from refreshable registries (team PDFs are never refreshed). */
export async function refreshTargets(sel: RefreshSelection = {}): Promise<RefreshTarget[]> {
  const where: SQL[] = [inArray(epds.source, sel.sources?.length ? sel.sources : [...REFRESHABLE_SOURCES])];
  if (sel.ids?.length) where.push(inArray(epds.id, sel.ids));
  return db
    .select({ id: epds.id, source: epds.source, externalId: epds.externalId, productName: epds.productName, validUntil: epds.validUntil })
    .from(epds)
    .where(and(...where))
    .orderBy(asc(epds.id));
}

/**
 * Runs the refresh against Postgres. Each EPD is written in its own transaction, so one failing
 * EPD neither blocks nor rolls back the others.
 */
export async function refreshCachedEpds(sel: RefreshSelection = {}, opts: RefreshOptions = {}, fetcher: RefreshFetcher = registryFetcher): Promise<RefreshReport> {
  const targets = await refreshTargets(sel);
  const reports: RefreshReport[] = [];
  for (const t of targets) {
    // ask the registry before opening the transaction, so no row lock is held during the network call
    const fetched = await fetcher(t).then(
      (r) => () => Promise.resolve(r),
      (e: unknown) => () => Promise.reject(e)
    );
    const [local] = await db.select({ teamId: epds.teamId, confirmed: epds.confirmed }).from(epds).where(eq(epds.id, t.id));
    try {
      reports.push(
        await db.transaction((tx) => refreshEpds([t], fetched, dbVersionStore(tx, local ?? { teamId: null, confirmed: true }), opts))
      );
    } catch (e) {
      // a failed statement aborts the transaction, so the commit itself throws
      reports.push({
        items: [{ id: t.id, source: t.source, externalId: t.externalId, productName: t.productName, outcome: 'error', message: (e as Error)?.message ?? String(e), expired: false }],
        counts: { unchanged: 0, new_version: 0, replaced: 0, unavailable: 0, error: 1, skipped: 0 },
        expired: 0,
      });
    }
  }
  const items = reports.flatMap((r) => r.items);
  const counts = { unchanged: 0, new_version: 0, replaced: 0, unavailable: 0, error: 0, skipped: 0 };
  for (const i of items) counts[i.outcome]++;
  return { items, counts, expired: items.filter((i) => i.expired).length };
}
