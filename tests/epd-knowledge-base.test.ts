import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { normalizeQuarryProduct } from '@/lib/quarry/normalize';
import {
  canonicalJson,
  epdContentHash,
  planEpdWrite,
  refreshEpds,
  versionRecord,
  writeEpdContent,
  type CurrentEpd,
  type EpdContent,
  type EpdVersionRecord,
  type EpdVersionStore,
  type RefreshFetcher,
  type RefreshTarget,
} from '@/lib/epd/knowledge-base';
import { resultsToStore } from '@/lib/calc/ledger';
import type { EpdSource } from '@/lib/db/schema';

const fixture = (name: string) =>
  JSON.parse(JSON.parse(readFileSync(`data/fixtures/quarry/${name}.json`, 'utf8')).content[0].text);

function quarryContent(name: string): EpdContent {
  const n = normalizeQuarryProduct(fixture(name))!;
  return { epd: n.epd, stages: n.stages, split: n.split, stagePages: {} };
}

/** Same deep copy the DB gives back (jsonb / numeric round trip), so nothing is shared by reference. */
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

type Row = CurrentEpd & { source: EpdSource; externalId: string; content: EpdContent; fetchedAt: Date; checkedAt: Date };
type VersionRow = { epdId: number; versionNumber: number; retrievedAt: Date; contentHash: string | null; record: EpdVersionRecord; rawPayload: string };

/** In-memory EpdVersionStore with the semantics of dbVersionStore (lib/epd/store.ts). */
function memoryStore() {
  const rows: Row[] = [];
  const versions: VersionRow[] = [];
  const store: EpdVersionStore = {
    async findCurrent(source, externalId) {
      const r = rows.find((x) => x.source === source && x.externalId === externalId);
      return r ? { id: r.id, contentHash: r.contentHash, versionNumber: r.versionNumber } : null;
    },
    async storedContent(id) {
      return clone(rows.find((r) => r.id === id)!.content);
    },
    async insertEpd(content, hash, at) {
      const id = rows.length + 1;
      rows.push({ id, source: content.epd.source, externalId: content.epd.externalId, contentHash: hash, versionNumber: 1, content: clone(content), fetchedAt: at, checkedAt: at });
      versions.push({ epdId: id, versionNumber: 1, retrievedAt: at, contentHash: hash, record: clone(versionRecord(content)), rawPayload: canonicalJson(content.epd.rawJson) });
      return id;
    },
    async addVersion(id, content, hash, versionNumber, at) {
      const r = rows.find((x) => x.id === id)!;
      Object.assign(r, { content: clone(content), contentHash: hash, versionNumber, fetchedAt: at, checkedAt: at });
      versions.push({ epdId: id, versionNumber, retrievedAt: at, contentHash: hash, record: clone(versionRecord(content)), rawPayload: canonicalJson(content.epd.rawJson) });
    },
    async markChecked(id, at, fillHash) {
      const r = rows.find((x) => x.id === id)!;
      r.checkedAt = at;
      if (fillHash) {
        r.contentHash = fillHash;
        const v = versions.find((x) => x.epdId === id && x.versionNumber === r.versionNumber);
        if (v && v.contentHash === null) v.contentHash = fillHash;
      }
    },
  };
  /** Everything except checked_at, to compare "nothing changed". */
  const snapshot = () => clone({ rows: rows.map(({ checkedAt: _c, ...r }) => r), versions });
  return { store, rows, versions, snapshot };
}

const T0 = new Date('2026-01-10T08:00:00Z');
const T1 = new Date('2026-06-01T08:00:00Z');
const T2 = new Date('2026-11-13T08:00:00Z');

const target = (r: Row): RefreshTarget => ({ id: r.id, source: r.source, externalId: r.externalId, productName: r.content.epd.productName, validUntil: r.content.epd.validUntil });
const fetchAlways = (c: EpdContent): RefreshFetcher => async () => ({ status: 'ok', content: clone(c) });

/** The registry now publishes a corrected A1-A3 value. */
function changed(c: EpdContent, a1a3: number): EpdContent {
  const out = clone(c);
  out.stages['A1-A3'] = a1a3;
  (out.epd.rawJson as { gwp_values: Record<string, number> }).gwp_values['A1-A3'] = a1a3;
  return out;
}

describe('content hash', () => {
  it('is stable across key order, null vs missing and a DB round trip', () => {
    const c = quarryContent('get_product_2432');
    const reordered: EpdContent = {
      stagePages: { 'A1-A3': null },
      split: c.split,
      stages: Object.fromEntries(Object.entries(c.stages).reverse()),
      epd: Object.fromEntries(Object.entries(clone(c.epd)).reverse()) as EpdContent['epd'],
    };
    expect(epdContentHash(reordered)).toBe(epdContentHash(c));
    expect(epdContentHash(clone(c))).toBe(epdContentHash(c));
  });

  it('ignores the expired flag (recomputed on read) but not other flags', () => {
    const c = quarryContent('get_product_2432');
    const exp = clone(c);
    exp.epd.qualityFlags = [...exp.epd.qualityFlags, 'expired'];
    expect(epdContentHash(exp)).toBe(epdContentHash(c));
    const other = clone(c);
    other.epd.qualityFlags = [...other.epd.qualityFlags, 'no_a1a3'];
    expect(epdContentHash(other)).not.toBe(epdContentHash(c));
  });

  it('changes when a stage value, the split or the raw payload changes', () => {
    const c = quarryContent('get_product_2432');
    const h = epdContentHash(c);
    expect(epdContentHash(changed(c, 250))).not.toBe(h);
    const raw = clone(c);
    (raw.epd.rawJson as Record<string, unknown>).extra = 1;
    expect(epdContentHash(raw)).not.toBe(h);
  });
});

describe('planEpdWrite', () => {
  it('insert / unchanged / new version', () => {
    expect(planEpdWrite(null, null, 'a')).toEqual({ kind: 'insert', versionNumber: 1 });
    expect(planEpdWrite({ id: 1, contentHash: 'a', versionNumber: 3 }, 'a', 'a')).toEqual({ kind: 'unchanged', versionNumber: 3, fillHash: false });
    expect(planEpdWrite({ id: 1, contentHash: 'a', versionNumber: 3 }, 'a', 'b')).toEqual({ kind: 'new_version', versionNumber: 4 });
    expect(planEpdWrite({ id: 1, contentHash: null, versionNumber: 1 }, 'a', 'a')).toEqual({ kind: 'unchanged', versionNumber: 1, fillHash: true });
  });
});

describe('refresh', () => {
  it('refreshing an unchanged EPD changes nothing', async () => {
    const kb = memoryStore();
    const c = quarryContent('get_product_2432');
    await writeEpdContent(kb.store, c, T0);
    const before = kb.snapshot();
    const report = await refreshEpds([target(kb.rows[0])], fetchAlways(c), kb.store, { now: T1 });
    expect(report.items[0]).toMatchObject({ outcome: 'unchanged', versionNumber: 1 });
    expect(kb.snapshot()).toEqual(before);
    expect(kb.rows[0].fetchedAt).toEqual(T0); // dataset version recorded on results stays the same
    expect(kb.rows[0].checkedAt).toEqual(T1);
    expect(kb.versions).toHaveLength(1);
  });

  it('refreshing a changed EPD creates a new version and keeps the old one', async () => {
    const kb = memoryStore();
    const c = quarryContent('get_product_2432');
    await writeEpdContent(kb.store, c, T0);
    const v1 = clone(kb.versions[0]);
    const report = await refreshEpds([target(kb.rows[0])], fetchAlways(changed(c, 250)), kb.store, { now: T1 });
    expect(report.items[0]).toMatchObject({ outcome: 'new_version', versionNumber: 2 });
    expect(kb.versions).toHaveLength(2);
    expect(clone(kb.versions[0])).toEqual(v1);
    expect(kb.versions[0].record.stages['A1-A3']).toBe(241);
    expect(kb.versions[1]).toMatchObject({ versionNumber: 2, retrievedAt: T1 });
    expect(kb.versions[1].record.stages['A1-A3']).toBe(250);
    expect(kb.rows[0]).toMatchObject({ versionNumber: 2, fetchedAt: T1 });
    expect(kb.rows[0].content.stages['A1-A3']).toBe(250);

    // a second refresh with the same new content is unchanged again
    const again = await refreshEpds([target(kb.rows[0])], fetchAlways(changed(c, 250)), kb.store, { now: T2 });
    expect(again.items[0]).toMatchObject({ outcome: 'unchanged', versionNumber: 2 });
    expect(kb.versions).toHaveLength(2);
  });

  it('results record the dataset version: unchanged keeps it, a new version moves it', async () => {
    const kb = memoryStore();
    const c = quarryContent('get_product_2432');
    const { id } = await writeEpdContent(kb.store, c, T0);
    const line = { lines: [{ included: true, lineItemId: 1, epd: { id }, stages: [{ stage: 'A1-A3' as const, kgCo2e: 241 }] }] };
    const versionOf = () => kb.rows[0].fetchedAt;
    const scope = { variantId: 1, modelVersionId: 1 };
    const stamp = () => resultsToStore(scope, line as never, versionOf)[0].epdVersion;
    expect(stamp()).toEqual(T0);
    await refreshEpds([target(kb.rows[0])], fetchAlways(c), kb.store, { now: T1 });
    expect(stamp()).toEqual(T0);
    await refreshEpds([target(kb.rows[0])], fetchAlways(changed(c, 250)), kb.store, { now: T2 });
    expect(stamp()).toEqual(T2);
    expect(kb.versions.find((v) => v.retrievedAt.getTime() === T2.getTime())?.versionNumber).toBe(2);
  });

  it('a row without a hash (cached before #20) is compared by its stored values', async () => {
    const kb = memoryStore();
    const c = quarryContent('get_product_2432');
    await writeEpdContent(kb.store, c, T0);
    kb.rows[0].contentHash = null;
    kb.versions[0].contentHash = null;
    const report = await refreshEpds([target(kb.rows[0])], fetchAlways(c), kb.store, { now: T1 });
    expect(report.items[0].outcome).toBe('unchanged');
    expect(kb.rows[0].contentHash).toBe(epdContentHash(c));
    expect(kb.versions).toHaveLength(1);
    expect(kb.versions[0].contentHash).toBe(epdContentHash(c));
  });

  it('a changed row without a hash gets its old hash recorded and a new version', async () => {
    const kb = memoryStore();
    const c = quarryContent('get_product_2432');
    await writeEpdContent(kb.store, c, T0);
    kb.rows[0].contentHash = null;
    kb.versions[0].contentHash = null;
    const report = await refreshEpds([target(kb.rows[0])], fetchAlways(changed(c, 250)), kb.store, { now: T1 });
    expect(report.items[0]).toMatchObject({ outcome: 'new_version', versionNumber: 2 });
    expect(kb.versions.map((v) => v.contentHash)).toEqual([epdContentHash(c), epdContentHash(changed(c, 250))]);
  });

  it('dry run compares without writing', async () => {
    const kb = memoryStore();
    const c = quarryContent('get_product_2432');
    await writeEpdContent(kb.store, c, T0);
    const before = clone({ rows: kb.rows, versions: kb.versions });
    const report = await refreshEpds([target(kb.rows[0])], fetchAlways(changed(c, 250)), kb.store, { now: T1, dryRun: true });
    expect(report.items[0]).toMatchObject({ outcome: 'new_version', versionNumber: 2 });
    expect(clone({ rows: kb.rows, versions: kb.versions })).toEqual(before);
  });

  it('flags expired EPDs, skips PDFs, reports unavailable and errors without stopping', async () => {
    const kb = memoryStore();
    const c = quarryContent('get_product_2432');
    const old = clone(c);
    old.epd.externalId = '1:1';
    old.epd.validUntil = '2025-01-01';
    await writeEpdContent(kb.store, c, T0);
    await writeEpdContent(kb.store, old, T0);
    const pdf: RefreshTarget = { id: 99, source: 'pdf', externalId: 'team1:x', productName: 'PDF', validUntil: null };
    const gone: RefreshTarget = { id: 98, source: 'soda4lca', externalId: 'u:1', productName: 'Gone', validUntil: '2024-12-31' };
    const broken: RefreshTarget = { id: 97, source: 'quarry', externalId: '5:5', productName: 'Broken', validUntil: null };
    const fetcher: RefreshFetcher = async (t) => {
      if (t.id === 98) return { status: 'unavailable', reason: 'dataset not found on the node' };
      if (t.id === 97) throw new Error('Quarry is unreachable');
      return { status: 'ok', content: clone(t.id === 1 ? c : old) };
    };
    const report = await refreshEpds([target(kb.rows[0]), target(kb.rows[1]), pdf, gone, broken], fetcher, kb.store, { now: T2 });
    expect(report.items.map((i) => [i.id, i.outcome, i.expired])).toEqual([
      [1, 'unchanged', false],
      [2, 'unchanged', true],
      [99, 'skipped', false],
      [98, 'unavailable', true],
      [97, 'error', false],
    ]);
    expect(report.counts).toMatchObject({ unchanged: 2, skipped: 1, unavailable: 1, error: 1 });
    expect(report.expired).toBe(2);
  });

  it('a Quarry product that now points to another document stores it as its own EPD and keeps the old one', async () => {
    const kb = memoryStore();
    const c = quarryContent('get_product_2432');
    await writeEpdContent(kb.store, c, T0);
    const before = clone(kb.rows[0]);
    const other = changed(c, 230);
    other.epd.externalId = '2432:9999';
    const report = await refreshEpds([target(kb.rows[0])], fetchAlways(other), kb.store, { now: T1 });
    expect(report.items[0]).toMatchObject({ outcome: 'replaced', replacedBy: { id: 2, externalId: '2432:9999' } });
    expect(clone(kb.rows[0])).toEqual(before);
    expect(kb.rows[1]).toMatchObject({ externalId: '2432:9999', versionNumber: 1 });
  });
});
