/**
 * Append-only result ledger. Pure functions, no I/O.
 *
 * Stored results are never changed or deleted, and every row belongs to one model version
 * (issue #17). A recalculation works on one version only: it compares the freshly computed rows
 * with that version's current stored rows per (line item, stage):
 *   - same value, same EPD and EPD version, same calc/method version → keep the stored row
 *   - anything differs → insert a new row and supersede the old one
 *   - the line/stage no longer produces a value → supersede the old row (no replacement)
 * Rows of other versions are never touched; they stay current for their own version.
 * Only current rows of the latest version count towards totals and comparisons.
 */
import { CALC_VERSION, METHOD_VERSION, STAGES, type Stage, type VariantResult } from './engine';

export type ResultStamp = {
  calcVersion: string;
  methodVersion: string;
  epdId: number | null;
  epdVersion: Date | null;
};

export type NewResult = ResultStamp & {
  variantId: number;
  modelVersionId: number;
  lineItemId: number;
  stage: Stage;
  kgCo2e: number;
};

export type StoredResult = Omit<NewResult, 'modelVersionId'> & {
  /** null only for rows written before model versions existed (backfilled by migration 0003) */
  modelVersionId: number | null;
  id: number;
  isCurrent: boolean;
  supersededBy: number | null;
  supersededAt: Date | null;
  createdAt: Date;
};

export type LedgerPlan = {
  /** rows to insert (new or changed values) */
  insert: NewResult[];
  /** current rows to mark superseded; `replacedBy` is the key of the inserted row replacing it, if any */
  supersede: { id: number; replacedBy: string | null }[];
  /** current rows that stay current unchanged */
  keep: number[];
};

export const resultKey = (r: { lineItemId: number; stage: string }) => `${r.lineItemId}|${r.stage}`;

export type ResultScope = { variantId: number; modelVersionId: number };

/** Rows to store for a computed model version: one per included line and stage, stamped with versions. */
export function resultsToStore(
  scope: ResultScope,
  result: Pick<VariantResult, 'lines'> & Partial<Pick<VariantResult, 'biogenic'>>,
  epdVersionOf: (epdId: number) => Date | null
): NewResult[] {
  // Stored results are always GWP-total; the biogenic toggle is display-only (decision 69).
  if (result.biogenic && !result.biogenic.included) throw new Error('stored results must use GWP-total (biogenic carbon included)');
  return result.lines
    .filter((l) => l.included)
    .flatMap((l) => {
      const epdId = l.epd?.id ?? null;
      const epdVersion = epdId === null ? null : epdVersionOf(epdId);
      return l.stages.map((s) => ({
        variantId: scope.variantId,
        modelVersionId: scope.modelVersionId,
        lineItemId: l.lineItemId,
        stage: s.stage,
        kgCo2e: s.kgCo2e,
        calcVersion: CALC_VERSION,
        methodVersion: METHOD_VERSION,
        epdId,
        epdVersion,
      }));
    });
}

const time = (d: Date | null) => (d ? d.getTime() : null);

function sameResult(a: StoredResult, b: NewResult): boolean {
  return (
    a.kgCo2e === b.kgCo2e &&
    a.calcVersion === b.calcVersion &&
    a.methodVersion === b.methodVersion &&
    a.epdId === b.epdId &&
    time(a.epdVersion) === time(b.epdVersion)
  );
}

type Scoped = { isCurrent: boolean; modelVersionId: number | null };

/**
 * Current rows, optionally of one model version only. Totals and comparisons pass the latest
 * version's id; older versions are read the same way when they are viewed.
 */
export function currentResults<T extends Scoped>(rows: T[], modelVersionId?: number): T[] {
  return rows.filter((r) => r.isCurrent && (modelVersionId === undefined || r.modelVersionId === modelVersionId));
}

/**
 * Decide what recalculating one model version writes. Only that version's current rows can be
 * superseded; other versions' rows are left as they are. Never proposes changing a stored value.
 */
export function planLedger(stored: StoredResult[], next: NewResult[], modelVersionId: number): LedgerPlan {
  const wrong = next.find((n) => n.modelVersionId !== modelVersionId);
  if (wrong) throw new Error(`result for line ${wrong.lineItemId} belongs to version ${wrong.modelVersionId}, not ${modelVersionId}`);
  const current = new Map(currentResults(stored, modelVersionId).map((r) => [resultKey(r), r]));
  const insert: NewResult[] = [];
  const supersede: LedgerPlan['supersede'] = [];
  const keep: number[] = [];
  const seen = new Set<string>();
  for (const n of next) {
    const k = resultKey(n);
    if (seen.has(k)) throw new Error(`duplicate result for line ${n.lineItemId} stage ${n.stage}`);
    seen.add(k);
    const old = current.get(k);
    if (old && sameResult(old, n)) {
      keep.push(old.id);
      continue;
    }
    insert.push(n);
    if (old) supersede.push({ id: old.id, replacedBy: k });
  }
  for (const [k, old] of current) if (!seen.has(k)) supersede.push({ id: old.id, replacedBy: null });
  return { insert, supersede, keep };
}

/** Applies a plan in memory, as the database would (used by tests and to reason about the ledger). */
export function applyLedger(stored: StoredResult[], plan: LedgerPlan, opts: { nextId: number; now: Date }): StoredResult[] {
  let id = opts.nextId;
  const inserted = plan.insert.map((n) => ({ ...n, id: id++, isCurrent: true, supersededBy: null, supersededAt: null, createdAt: opts.now }));
  const newId = new Map(inserted.map((r) => [resultKey(r), r.id]));
  const marks = new Map(plan.supersede.map((s) => [s.id, s.replacedBy === null ? null : newId.get(s.replacedBy) ?? null]));
  return [
    ...stored.map((r) =>
      marks.has(r.id) ? { ...r, isCurrent: false, supersededBy: marks.get(r.id) ?? null, supersededAt: opts.now } : r
    ),
    ...inserted,
  ];
}

/** Sum kg CO₂e per stage over current rows of one model version (normally the latest). */
export function totalsFromResults(
  rows: Pick<StoredResult, 'stage' | 'kgCo2e' | 'isCurrent' | 'modelVersionId'>[],
  modelVersionId: number
): Record<Stage, number> {
  const out = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  for (const r of currentResults(rows, modelVersionId)) out[r.stage] += r.kgCo2e;
  return out;
}
