/**
 * EPD knowledge base (#20): cached EPDs as versioned datasets with provenance.
 *
 * Every cached EPD is keyed by registry (`epds.source`) and the registry's id (`external_id`),
 * independent of any project. Its content (normalized values, stage values, GWP split and the raw
 * registry payload) is hashed; a write or refresh with the same hash changes nothing, a different
 * hash appends a new dataset version and keeps the old one. `epds.fetched_at` is the retrieval time
 * of the current version, which is what results record as `epd_version` (#19).
 *
 * Everything here is plain code with the storage and the registry injected, so the version and
 * refresh rules are tested without a database or network (tests/epd-knowledge-base.test.ts).
 */
import { createHash } from 'node:crypto';
import type { EpdRawFormat, EpdSource, EpdStandard, Stage } from '@/lib/db/schema';
import type { GwpSplit } from '@/lib/quarry/normalize';
import { isEpdValid, todayIso } from './quality';

/** Normalized EPD fields that are part of a dataset version (no local state such as team or confirmation). */
export type EpdRecord = {
  source: EpdSource;
  externalId: string;
  productName: string;
  manufacturer: string | null;
  manufacturerCountry: string | null;
  category: string | null;
  declaredUnit: string;
  declaredUnitAmount: number;
  densityKgM3: number | null;
  validUntil: string | null;
  sourceUrl: string | null;
  pdfPage: number | null;
  documentCode: string | null;
  scheme: string | null;
  standard: EpdStandard | null;
  referenceYear: number | null;
  publicationDate: string | null;
  qualityFlags: string[];
};

export type EpdContent = {
  epd: EpdRecord & { rawJson: unknown; rawFormat?: EpdRawFormat };
  stages: Partial<Record<Stage, number>>;
  split: Partial<Record<Stage, GwpSplit>>;
  stagePages: Partial<Record<Stage, number | null>>;
};

/** What `epd_versions.record` holds: the normalized values of one version (the raw payload is stored next to it). */
export type EpdVersionRecord = EpdRecord & Pick<EpdContent, 'stages' | 'split' | 'stagePages'>;

export const RECORD_FIELDS = [
  'source', 'externalId', 'productName', 'manufacturer', 'manufacturerCountry', 'category',
  'declaredUnit', 'declaredUnitAmount', 'densityKgM3', 'validUntil', 'sourceUrl', 'pdfPage',
  'documentCode', 'scheme', 'standard', 'referenceYear', 'publicationDate', 'qualityFlags',
] as const satisfies readonly (keyof EpdRecord)[];

export function pickRecord(e: EpdRecord): EpdRecord {
  return Object.fromEntries(RECORD_FIELDS.map((k) => [k, e[k]])) as EpdRecord;
}

export function versionRecord(c: EpdContent): EpdVersionRecord {
  return { ...pickRecord(c.epd), stages: c.stages, split: c.split, stagePages: c.stagePages };
}

/** Raw payload as stored text: XML (a string) as received, JSON as canonical JSON. */
export function rawPayloadText(c: EpdContent): string {
  const raw = c.epd.rawJson;
  return c.epd.rawFormat === 'xml' && typeof raw === 'string' ? raw : canonicalJson(raw);
}

/**
 * JSON with object keys sorted and null/undefined members dropped (a missing value and null mean
 * the same here, and the DB returns some absent values as null), so equal content gives equal text
 * no matter where it was read from.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value)) ?? 'null';
}

function canonicalize(v: unknown): unknown {
  if (Array.isArray(v)) return v.map((x) => (x === undefined ? null : canonicalize(x)));
  if (v instanceof Date) return v.toISOString();
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (x === null || x === undefined) continue;
      out[k] = canonicalize(x);
    }
    return out;
  }
  return v;
}

/**
 * sha256 (hex) of an EPD's content: normalized fields, stage values, GWP split, PDF pages and the
 * raw payload. `expired` is left out of the flags: it is recomputed against today on every read
 * (#4), so an EPD running out of validity is not a new dataset.
 */
export function epdContentHash(c: EpdContent): string {
  const record = versionRecord(c);
  const hashed = {
    ...record,
    qualityFlags: [...new Set(record.qualityFlags.filter((f) => f !== 'expired'))].sort(),
    raw: rawPayloadText(c),
    rawFormat: c.epd.rawFormat ?? 'json',
  };
  return createHash('sha256').update(canonicalJson(hashed)).digest('hex');
}

// ---------------------------------------------------------------------------
// Writing a fetched EPD
// ---------------------------------------------------------------------------

export type CurrentEpd = { id: number; contentHash: string | null; versionNumber: number };

export type EpdWritePlan =
  | { kind: 'insert'; versionNumber: 1 }
  | { kind: 'unchanged'; versionNumber: number; fillHash: boolean }
  | { kind: 'new_version'; versionNumber: number };

/**
 * What to do with fetched content. `storedHash` is the current version's hash (computed from the
 * stored values when the row predates #20 and has none yet; `fillHash` then says to store it).
 */
export function planEpdWrite(current: CurrentEpd | null, storedHash: string | null, incomingHash: string): EpdWritePlan {
  if (!current) return { kind: 'insert', versionNumber: 1 };
  if (storedHash === incomingHash) return { kind: 'unchanged', versionNumber: current.versionNumber, fillHash: current.contentHash === null };
  return { kind: 'new_version', versionNumber: current.versionNumber + 1 };
}

/** Storage used by `writeEpdContent`; the DB implementation is `dbVersionStore` in lib/epd/store.ts. */
export interface EpdVersionStore {
  findCurrent(source: EpdSource, externalId: string): Promise<CurrentEpd | null>;
  /** The current version's content as stored (only needed for rows without a hash) */
  storedContent(id: number): Promise<EpdContent>;
  /** New EPD: `epds` row, stage values and version 1 */
  insertEpd(content: EpdContent, hash: string, at: Date): Promise<number>;
  /** Changed EPD: append version `versionNumber`, make it the current values of `epds` */
  addVersion(id: number, content: EpdContent, hash: string, versionNumber: number, at: Date): Promise<void>;
  /** Unchanged EPD: record the check; `fillHash` stores the hash on a row that had none */
  markChecked(id: number, at: Date, fillHash: string | null): Promise<void>;
}

export type EpdWriteOutcome = {
  id: number;
  kind: 'inserted' | 'unchanged' | 'new_version';
  versionNumber: number;
  contentHash: string;
};

export async function currentHash(store: EpdVersionStore, current: CurrentEpd): Promise<string> {
  return current.contentHash ?? epdContentHash(await store.storedContent(current.id));
}

/** Stores fetched content: inserts, records an unchanged check, or appends a new version. */
export async function writeEpdContent(store: EpdVersionStore, content: EpdContent, now: Date): Promise<EpdWriteOutcome> {
  const hash = epdContentHash(content);
  const current = await store.findCurrent(content.epd.source, content.epd.externalId);
  const stored = current ? await currentHash(store, current) : null;
  const plan = planEpdWrite(current, stored, hash);
  // a row cached before #20 that changed: record the old version's hash before appending the new one
  if (plan.kind === 'new_version' && current!.contentHash === null) await store.markChecked(current!.id, now, stored);
  switch (plan.kind) {
    case 'insert':
      return { id: await store.insertEpd(content, hash, now), kind: 'inserted', versionNumber: 1, contentHash: hash };
    case 'unchanged':
      await store.markChecked(current!.id, now, plan.fillHash ? hash : null);
      return { id: current!.id, kind: 'unchanged', versionNumber: plan.versionNumber, contentHash: hash };
    case 'new_version':
      await store.addVersion(current!.id, content, hash, plan.versionNumber, now);
      return { id: current!.id, kind: 'new_version', versionNumber: plan.versionNumber, contentHash: hash };
  }
}

// ---------------------------------------------------------------------------
// Refresh
// ---------------------------------------------------------------------------

/** Registries that can be asked again. PDF EPDs were uploaded by a team, `fallback` rows have no registry. */
export const REFRESHABLE_SOURCES = ['quarry', 'soda4lca'] as const satisfies readonly EpdSource[];

export function isRefreshable(source: string): boolean {
  return (REFRESHABLE_SOURCES as readonly string[]).includes(source);
}

export type RefreshTarget = {
  id: number;
  source: EpdSource;
  externalId: string;
  productName: string;
  validUntil: string | null;
};

export type RefreshFetchResult =
  | { status: 'ok'; content: EpdContent }
  /** the registry answered but has no usable dataset any more (removed, or no GWP values) */
  | { status: 'unavailable'; reason: string };

export type RefreshFetcher = (target: RefreshTarget) => Promise<RefreshFetchResult>;

export type RefreshOutcome = 'unchanged' | 'new_version' | 'replaced' | 'unavailable' | 'error' | 'skipped';

export type RefreshItem = {
  id: number;
  source: EpdSource;
  externalId: string;
  productName: string;
  outcome: RefreshOutcome;
  /** current version number after the refresh (unchanged / new_version) */
  versionNumber?: number;
  /** `replaced`: the registry now resolves to another document, stored as this EPD */
  replacedBy?: { id: number; externalId: string };
  message?: string;
  /** valid_until is before today (after the refresh); feeds the `expired` quality flag */
  expired: boolean;
};

export type RefreshReport = {
  items: RefreshItem[];
  counts: Record<RefreshOutcome, number>;
  expired: number;
};

export type RefreshOptions = {
  now?: Date;
  /** compare only; nothing is written */
  dryRun?: boolean;
};

/**
 * Re-fetches each target from its registry and compares the content hash. Unchanged → nothing
 * changes but `checked_at`; changed → a new dataset version (the old one is kept); the registry
 * resolving to another document (a Quarry product whose preferred EPD changed) → the new document
 * is stored as its own EPD and the old one stays as it is. One failing EPD does not stop the run.
 */
export async function refreshEpds(
  targets: RefreshTarget[],
  fetcher: RefreshFetcher,
  store: EpdVersionStore,
  opts: RefreshOptions = {}
): Promise<RefreshReport> {
  const now = opts.now ?? new Date();
  const today = todayIso(now);
  const items: RefreshItem[] = [];
  for (const t of targets) {
    const base = { id: t.id, source: t.source, externalId: t.externalId, productName: t.productName };
    const expiredNow = isEpdValid(t.validUntil, today) === false;
    if (!isRefreshable(t.source)) {
      items.push({ ...base, outcome: 'skipped', message: `${t.source} EPDs have no registry to refresh from`, expired: expiredNow });
      continue;
    }
    try {
      const fetched = await fetcher(t);
      if (fetched.status === 'unavailable') {
        items.push({ ...base, outcome: 'unavailable', message: fetched.reason, expired: expiredNow });
        continue;
      }
      const content = fetched.content;
      const expired = isEpdValid(content.epd.validUntil, today) === false;
      if (content.epd.source !== t.source || content.epd.externalId !== t.externalId) {
        const replacedId = opts.dryRun
          ? (await store.findCurrent(content.epd.source, content.epd.externalId))?.id ?? -1
          : (await writeEpdContent(store, content, now)).id;
        items.push({
          ...base,
          outcome: 'replaced',
          replacedBy: { id: replacedId, externalId: content.epd.externalId },
          message: `registry now points to ${content.epd.externalId}; this EPD is kept unchanged`,
          expired: expiredNow,
        });
        continue;
      }
      if (opts.dryRun) {
        const current = await store.findCurrent(t.source, t.externalId);
        const stored = current ? await currentHash(store, current) : null;
        const plan = planEpdWrite(current, stored, epdContentHash(content));
        const outcome: RefreshOutcome = plan.kind === 'unchanged' ? 'unchanged' : 'new_version';
        items.push({ ...base, outcome, versionNumber: plan.versionNumber, expired });
        continue;
      }
      const res = await writeEpdContent(store, content, now);
      items.push({ ...base, outcome: res.kind === 'unchanged' ? 'unchanged' : 'new_version', versionNumber: res.versionNumber, expired });
    } catch (e) {
      items.push({ ...base, outcome: 'error', message: (e as Error)?.message ?? String(e), expired: expiredNow });
    }
  }
  const counts: Record<RefreshOutcome, number> = { unchanged: 0, new_version: 0, replaced: 0, unavailable: 0, error: 0, skipped: 0 };
  for (const i of items) counts[i.outcome]++;
  return { items, counts, expired: items.filter((i) => i.expired).length };
}
