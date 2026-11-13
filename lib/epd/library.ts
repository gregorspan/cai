import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { epdVersions, epds } from '@/lib/db/schema';
import { currentQualityFlags, daysValid, todayIso } from './quality';

export type LibraryEpd = {
  id: number;
  source: string;
  externalId: string;
  productName: string;
  manufacturer: string | null;
  manufacturerCountry: string | null;
  scheme: string | null;
  standard: string | null;
  documentCode: string | null;
  validUntil: string | null;
  daysValid: number | null;
  sourceUrl: string | null;
  versionNumber: number;
  versions: number;
  fetchedAt: Date;
  checkedAt: Date | null;
  contentHash: string | null;
  qualityFlags: string[];
  teamId: number | null;
};

/**
 * Cached EPDs for the library page (#20): shared registry EPDs plus this team's confirmed PDF
 * EPDs, optionally filtered by a search text and to expired ones. Expiry is computed against today.
 */
export async function libraryEpds(teamId: number, opts: { q?: string; expiredOnly?: boolean; limit?: number } = {}): Promise<LibraryEpd[]> {
  const today = todayIso();
  const visible = or(sql`${epds.teamId} is null`, and(eq(epds.teamId, teamId), eq(epds.confirmed, true)));
  const q = opts.q?.trim();
  const search = q
    ? or(...[epds.productName, epds.manufacturer, epds.scheme, epds.documentCode, epds.category, epds.externalId].map((c) => ilike(c, `%${q.replace(/[%_\\]/g, '\\$&')}%`)))
    : undefined;
  const expired = opts.expiredOnly ? sql`${epds.validUntil} ~ '^\\d{4}-\\d{2}-\\d{2}' and left(${epds.validUntil}, 10) < ${today}` : undefined;
  const rows = await db
    .select()
    .from(epds)
    .where(and(visible, search, expired))
    .orderBy(epds.productName)
    .limit(opts.limit ?? 300);
  const counts = rows.length
    ? await db
        .select({ epdId: epdVersions.epdId, n: sql<number>`count(*)::int` })
        .from(epdVersions)
        .where(inArray(epdVersions.epdId, rows.map((r) => r.id)))
        .groupBy(epdVersions.epdId)
    : [];
  const n = new Map(counts.map((c) => [c.epdId, c.n]));
  return rows.map((r) => ({
    id: r.id,
    source: r.source,
    externalId: r.externalId,
    productName: r.productName,
    manufacturer: r.manufacturer,
    manufacturerCountry: r.manufacturerCountry,
    scheme: r.scheme,
    standard: r.standard,
    documentCode: r.documentCode,
    validUntil: r.validUntil,
    daysValid: daysValid(r.validUntil, today),
    sourceUrl: r.sourceUrl,
    versionNumber: r.versionNumber,
    versions: n.get(r.id) ?? 0,
    fetchedAt: r.fetchedAt,
    checkedAt: r.checkedAt,
    contentHash: r.contentHash,
    qualityFlags: currentQualityFlags(r.qualityFlags, r.validUntil, today),
    teamId: r.teamId,
  }));
}

/** Dataset versions of one EPD, newest first (for the library detail). */
export async function epdVersionHistory(epdId: number) {
  return db
    .select({
      versionNumber: epdVersions.versionNumber,
      retrievedAt: epdVersions.retrievedAt,
      contentHash: epdVersions.contentHash,
      validUntil: epdVersions.validUntil,
      sourceUrl: epdVersions.sourceUrl,
      rawFormat: epdVersions.rawFormat,
    })
    .from(epdVersions)
    .where(eq(epdVersions.epdId, epdId))
    .orderBy(desc(epdVersions.versionNumber));
}
