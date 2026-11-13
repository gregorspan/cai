import { and, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { epdStageValues, epdVersions, epds, type Epd, type EpdSource } from '@/lib/db/schema';
import type { EngineEpd, Stage } from '@/lib/calc/engine';
import type { GwpSplit, NormalizedEpd } from '@/lib/quarry/normalize';
import { tokens } from '@/lib/text/similarity';
import { currentQualityFlags, todayIso } from './quality';
import {
  pickRecord,
  rawPayloadText,
  versionRecord,
  writeEpdContent,
  type EpdContent,
  type EpdVersionStore,
  type EpdWriteOutcome,
} from './knowledge-base';

export type EpdWithStages = Epd & {
  stages: Partial<Record<Stage, number>>;
  stagePages: Partial<Record<Stage, number | null>>;
  /** EN 15804+A2 GWP split per stage; only stages with a declared part are present */
  split: Partial<Record<Stage, GwpSplit>>;
};

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Exec = typeof db | Tx;

/** Local state of a cached EPD that is not part of its dataset (who uploaded it, whether it was confirmed). */
type LocalEpdState = { teamId: number | null; confirmed: boolean };

class InsertConflict extends Error {}

function epdColumns(content: EpdContent, local: LocalEpdState) {
  const e = content.epd;
  return {
    ...pickRecord(e),
    teamId: local.teamId,
    confirmed: local.confirmed,
    rawJson: (e.rawJson ?? null) as object,
    rawFormat: e.rawFormat ?? 'json',
  };
}

async function replaceStageValues(tx: Tx, epdId: number, content: EpdContent) {
  await tx.delete(epdStageValues).where(eq(epdStageValues.epdId, epdId));
  const stageRows = Object.entries(content.stages).map(([stage, gwp]) => ({
    epdId,
    stage: stage as Stage,
    gwpTotal: gwp!,
    gwpFossil: content.split[stage as Stage]?.fossil ?? null,
    gwpBiogenic: content.split[stage as Stage]?.biogenic ?? null,
    gwpLuluc: content.split[stage as Stage]?.luluc ?? null,
    pdfPage: content.stagePages[stage as Stage] ?? null,
  }));
  if (stageRows.length) await tx.insert(epdStageValues).values(stageRows);
}

function versionRow(epdId: number, content: EpdContent, hash: string, versionNumber: number, at: Date) {
  return {
    epdId,
    versionNumber,
    retrievedAt: at,
    contentHash: hash,
    sourceUrl: content.epd.sourceUrl,
    validUntil: content.epd.validUntil,
    rawFormat: content.epd.rawFormat ?? 'json',
    rawPayload: rawPayloadText(content),
    record: versionRecord(content),
  };
}

/** The knowledge-base storage (lib/epd/knowledge-base.ts) on Postgres, inside one transaction. */
export function dbVersionStore(tx: Tx, local: LocalEpdState): EpdVersionStore {
  return {
    async findCurrent(source, externalId) {
      const [row] = await tx
        .select({ id: epds.id, contentHash: epds.contentHash, versionNumber: epds.versionNumber })
        .from(epds)
        .where(and(eq(epds.source, source), eq(epds.externalId, externalId)))
        .for('update');
      return row ?? null;
    },
    async storedContent(id) {
      const e = (await loadEpds([id], tx)).get(id);
      if (!e) throw new Error(`EPD ${id} not found`);
      return { epd: { ...pickRecord(e), rawJson: e.rawJson, rawFormat: e.rawFormat }, stages: e.stages, split: e.split, stagePages: e.stagePages };
    },
    async insertEpd(content, hash, at) {
      const [row] = await tx
        .insert(epds)
        .values({ ...epdColumns(content, local), fetchedAt: at, checkedAt: at, contentHash: hash, versionNumber: 1 })
        .onConflictDoNothing({ target: [epds.source, epds.externalId] })
        .returning({ id: epds.id });
      if (!row) throw new InsertConflict();
      await replaceStageValues(tx, row.id, content);
      await tx.insert(epdVersions).values(versionRow(row.id, content, hash, 1, at));
      return row.id;
    },
    async addVersion(id, content, hash, versionNumber, at) {
      await tx
        .update(epds)
        .set({ ...epdColumns(content, local), fetchedAt: at, checkedAt: at, contentHash: hash, versionNumber })
        .where(eq(epds.id, id));
      await replaceStageValues(tx, id, content);
      await tx.insert(epdVersions).values(versionRow(id, content, hash, versionNumber, at));
    },
    async markChecked(id, at, fillHash) {
      await tx.update(epds).set(fillHash ? { checkedAt: at, contentHash: fillHash } : { checkedAt: at }).where(eq(epds.id, id));
      if (fillHash) {
        await tx
          .update(epdVersions)
          .set({ contentHash: fillHash })
          .where(and(eq(epdVersions.epdId, id), sql`${epdVersions.contentHash} is null`, eq(epdVersions.versionNumber, sql`(select ${epds.versionNumber} from ${epds} where ${epds.id} = ${id})`)));
      }
    },
  };
}

/**
 * Stores a fetched or extracted EPD in the knowledge base (#20): new → inserted as version 1;
 * same content hash → nothing changes but `checked_at`; changed → a new dataset version, the old
 * one stays in `epd_versions`. `fetched_at` therefore only moves when the data changes, so results
 * stamped with it (#19) stay on the version they were calculated with.
 */
export async function writeEpd(
  content: EpdContent,
  local: LocalEpdState = { teamId: null, confirmed: true },
  now: Date = new Date()
): Promise<EpdWriteOutcome> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.transaction((tx) => writeEpdContent(dbVersionStore(tx, local), content, now));
    } catch (e) {
      // a parallel match inserted the same EPD first: run again, it is then found and compared
      if (e instanceof InsertConflict && attempt === 0) continue;
      throw e;
    }
  }
}

export async function upsertEpd(
  epd: Omit<NormalizedEpd['epd'], 'source' | 'pdfPage'> & { source: EpdSource; pdfPage: number | null; teamId?: number | null; confirmed?: boolean },
  stages: Partial<Record<Stage, number>>,
  stagePages: Partial<Record<Stage, number | null>> = {},
  split: Partial<Record<Stage, GwpSplit>> = {}
): Promise<number> {
  const res = await writeEpd(
    { epd: { ...pickRecord(epd), rawJson: epd.rawJson }, stages, split, stagePages },
    { teamId: epd.teamId ?? null, confirmed: epd.confirmed ?? true }
  );
  return res.id;
}

/** Stores a normalized Quarry / soda4LCA EPD with its stages and GWP split. */
export function upsertNormalizedEpd(n: {
  epd: Parameters<typeof upsertEpd>[0];
  stages: Partial<Record<Stage, number>>;
  split: Partial<Record<Stage, GwpSplit>>;
}): Promise<number> {
  return upsertEpd(n.epd, n.stages, {}, n.split);
}

export async function loadEpds(ids: number[], exec: Exec = db): Promise<Map<number, EpdWithStages>> {
  const out = new Map<number, EpdWithStages>();
  if (!ids.length) return out;
  const rows = await exec.select().from(epds).where(inArray(epds.id, ids));
  const sv = await exec.select().from(epdStageValues).where(inArray(epdStageValues.epdId, ids));
  for (const r of rows) out.set(r.id, { ...r, stages: {}, stagePages: {}, split: {} });
  for (const s of sv) {
    const e = out.get(s.epdId);
    if (!e) continue;
    e.stages[s.stage] = s.gwpTotal;
    e.stagePages[s.stage] = s.pdfPage;
    if (s.gwpFossil !== null || s.gwpBiogenic !== null || s.gwpLuluc !== null) {
      e.split[s.stage] = { fossil: s.gwpFossil, biogenic: s.gwpBiogenic, luluc: s.gwpLuluc };
    }
  }
  return out;
}

export async function findEpd(source: string, externalId: string): Promise<EpdWithStages | null> {
  const [row] = await db
    .select({ id: epds.id })
    .from(epds)
    .where(and(eq(epds.source, source as EpdSource), eq(epds.externalId, externalId)));
  if (!row) return null;
  return (await loadEpds([row.id])).get(row.id) ?? null;
}

export function toEngineEpd(e: EpdWithStages): EngineEpd {
  return {
    id: e.id,
    source: e.source,
    externalId: e.externalId,
    productName: e.productName,
    manufacturer: e.manufacturer,
    manufacturerCountry: e.manufacturerCountry,
    documentCode: e.documentCode,
    declaredUnit: e.declaredUnit,
    declaredUnitAmount: e.declaredUnitAmount,
    densityKgM3: e.densityKgM3,
    validUntil: e.validUntil,
    sourceUrl: e.sourceUrl,
    pdfPage: e.pdfPage,
    stages: e.stages,
    split: e.split,
    qualityFlags: e.qualityFlags,
  };
}

/** Last fallback: search EPDs already in the DB (shared Quarry/soda4LCA data + this team's PDFs). */
export async function searchCachedEpds(text: string, teamId: number | null, limit = 15): Promise<EpdWithStages[]> {
  const toks = tokens(text).filter((t) => t.length > 2).slice(0, 6);
  if (!toks.length) return [];
  const visible = teamId
    ? or(sql`${epds.teamId} is null`, eq(epds.teamId, teamId))
    : sql`${epds.teamId} is null`;
  const rows = await db
    .select({ id: epds.id })
    .from(epds)
    .where(
      and(
        visible,
        eq(epds.confirmed, true),
        or(...toks.flatMap((t) => [ilike(epds.productName, `%${t}%`), ilike(epds.category, `%${t}%`)]))
      )
    )
    .limit(limit);
  const map = await loadEpds(rows.map((r) => r.id));
  return [...map.values()];
}

export function cacheCandidateSummary(e: EpdWithStages) {
  return {
    id: `cache:${e.id}`,
    epd_source: e.source,
    name: e.productName,
    manufacturer: e.manufacturer,
    category: e.category,
    declared_unit: `${e.declaredUnitAmount} ${e.declaredUnit}`,
    density_kg_m3: e.densityKgM3,
    stages: Object.keys(e.stages),
    a1a3_gwp: e.stages['A1-A3'] ?? null,
    valid_until: e.validUntil,
    scheme: e.scheme,
    standard: e.standard,
    quality_flags: currentQualityFlags(e.qualityFlags, e.validUntil, todayIso()),
  };
}
