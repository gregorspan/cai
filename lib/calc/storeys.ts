import { STAGE_GROUPS, type Stage, type StageGroupKey } from './engine';

/**
 * Results by storey. Pure functions only: a line item inherits the storey of its linked IFC
 * elements; when those span several storeys, its quantity (and therefore its kg CO₂e, which is
 * linear in quantity) is split by element volume, falling back to area, then to element count.
 * Splits and per-storey totals are corrected so they sum back exactly to the input.
 */

export type StoreyElement = {
  globalId: string;
  lineItemId: number | null;
  storeyName: string | null;
  storeyElevation: number | null;
  volumeM3: number | null;
  areaM2: number | null;
};

export type StoreyRef = { key: string; name: string; elevation: number | null };

/** Bucket for elements that sit in no IfcBuildingStorey. */
export const NO_STOREY: StoreyRef = { key: '__no_storey', name: 'No storey in model', elevation: null };
/** Bucket for line items with no linked IFC element. */
export const NOT_IN_MODEL: StoreyRef = { key: '__not_in_model', name: 'Not linked to model', elevation: null };

export function storeyOf(el: Pick<StoreyElement, 'storeyName' | 'storeyElevation'>): StoreyRef {
  if (el.storeyName === null && el.storeyElevation === null) return NO_STOREY;
  const name = el.storeyName ?? `Storey at ${el.storeyElevation} m`;
  return { key: `${name}@${el.storeyElevation ?? ''}`, name, elevation: el.storeyElevation };
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

const f64 = new Float64Array(1);
const i64 = new BigInt64Array(f64.buffer);
/** Adjacent double towards +∞ (dir 1) or −∞ (dir -1). */
function nextFloat(x: number, dir: 1 | -1): number {
  if (x === 0) return dir * Number.MIN_VALUE;
  f64[0] = x;
  i64[0] += (x > 0) === (dir > 0) ? 1n : -1n;
  return f64[0];
}

/**
 * Nudges `parts` so that `parts.reduce((a, b) => a + b, 0) === target` holds exactly in floating
 * point. Only rounding noise is corrected: the last part first takes the remainder, then single
 * parts move by a few ulps until the left-to-right sum hits the target.
 */
export function balance(parts: number[], target: number): number[] {
  const out = [...parts];
  if (!out.length || !Number.isFinite(target) || sum(out) === target) return out;
  const last = out.length - 1;
  const original = out[last];
  out[last] = target - sum(out.slice(0, last));
  if (sum(out) === target) return out;
  out[last] = original;
  for (let i = last; i >= 0; i--) {
    const start = out[i];
    for (let step = 0; step < 256; step++) {
      const diff = target - sum(out);
      if (diff === 0) return out;
      out[i] = nextFloat(out[i], diff > 0 ? 1 : -1);
      if (Math.sign(target - sum(out)) === -Math.sign(diff)) break; // overshot: this part is too coarse
    }
    out[i] = start;
  }
  return parts.slice();
}

export type WeightBasis = 'volume' | 'area' | 'count';

/**
 * Share of a line item per storey, from its linked elements. Volume is used when every element has
 * a positive volume, otherwise area when every element has a positive area, otherwise each element
 * counts equally. No elements: the whole line is "not linked to model".
 */
export function storeyShares(elements: StoreyElement[]): { basis: WeightBasis | null; shares: { storey: StoreyRef; share: number }[] } {
  if (!elements.length) return { basis: null, shares: [{ storey: NOT_IN_MODEL, share: 1 }] };
  const positive = (x: number | null): x is number => x !== null && Number.isFinite(x) && x > 0;
  const basis: WeightBasis = elements.every((e) => positive(e.volumeM3))
    ? 'volume'
    : elements.every((e) => positive(e.areaM2))
      ? 'area'
      : 'count';
  const weightOf = (e: StoreyElement) => (basis === 'volume' ? e.volumeM3! : basis === 'area' ? e.areaM2! : 1);

  const byStorey = new Map<string, { storey: StoreyRef; weight: number }>();
  for (const e of elements) {
    const s = storeyOf(e);
    const cur = byStorey.get(s.key) ?? { storey: s, weight: 0 };
    cur.weight += weightOf(e);
    byStorey.set(s.key, cur);
  }
  const groups = sortStoreys([...byStorey.values()], (g) => g.storey);
  const total = sum(groups.map((g) => g.weight));
  return { basis, shares: groups.map((g) => ({ storey: g.storey, share: g.weight / total })) };
}

/** Splits `total` by `shares`; the parts sum back to `total` exactly. */
export function splitByShares(total: number, shares: number[]): number[] {
  return balance(shares.map((s) => total * s), total);
}

/** A line item's quantity per storey. */
export function splitQuantityByStorey(quantity: number, elements: StoreyElement[]) {
  const { basis, shares } = storeyShares(elements);
  const parts = splitByShares(quantity, shares.map((s) => s.share));
  return { basis, parts: shares.map((s, i) => ({ storey: s.storey, share: s.share, quantity: parts[i] })) };
}

/** Elevation order (lowest first), unnamed buckets last. */
export function sortStoreys<T>(items: T[], ref: (t: T) => StoreyRef): T[] {
  const rank = (s: StoreyRef) => (s.key === NOT_IN_MODEL.key ? 2 : s.key === NO_STOREY.key ? 1 : 0);
  return [...items].sort((a, b) => {
    const x = ref(a), y = ref(b);
    return (
      rank(x) - rank(y) ||
      (x.elevation ?? Infinity) - (y.elevation ?? Infinity) ||
      x.name.localeCompare(y.name)
    );
  });
}

/** Elements linked to each line item: the BOQ's GlobalId (if in the model) plus reverse links. */
export function elementsByLine(
  lines: { id: number; ifcGlobalId: string | null }[],
  elements: StoreyElement[]
): Map<number, StoreyElement[]> {
  const byGuid = new Map(elements.map((e) => [e.globalId, e]));
  const out = new Map<number, StoreyElement[]>();
  for (const l of lines) {
    const own = l.ifcGlobalId ? byGuid.get(l.ifcGlobalId) : undefined;
    out.set(l.id, own ? [own] : []);
  }
  for (const e of elements) {
    if (e.lineItemId === null) continue;
    const cur = out.get(e.lineItemId);
    if (cur && !cur.some((x) => x.globalId === e.globalId)) cur.push(e);
  }
  return out;
}

/** Stage groups that make up the A–C total (D is reported separately, never stacked in). */
export const STOREY_GROUPS = STAGE_GROUPS.filter((g) => g.key !== 'd');
export type StoreyGroupKey = Exclude<StageGroupKey, 'd'>;

export type StoreyLine = {
  lineItemId: number;
  included: boolean;
  stages: { stage: Stage; kgCo2e: number }[];
};

export type StoreyRow = StoreyRef & { groups: Record<StoreyGroupKey, number>; total: number; lines: number };

const emptyGroups = () => Object.fromEntries(STOREY_GROUPS.map((g) => [g.key, 0])) as Record<StoreyGroupKey, number>;

/**
 * kg CO₂e per storey and stage group. Only included lines count (same as the variant total).
 * Per group, the storey values sum exactly to `targets[group]` when given (pass the engine's
 * `byStageGroup` so the chart and the headline total agree to the last bit), otherwise to the
 * plain sum over lines.
 */
export function aggregateByStorey(
  lines: StoreyLine[],
  elementsOf: Map<number, StoreyElement[]>,
  targets?: Partial<Record<StoreyGroupKey, number>>
): StoreyRow[] {
  const rows = new Map<string, StoreyRow>();
  const lineTotals = emptyGroups();
  for (const l of lines) {
    if (!l.included) continue;
    const { shares } = storeyShares(elementsOf.get(l.lineItemId) ?? []);
    for (const g of STOREY_GROUPS) {
      const kg = l.stages.filter((s) => (g.stages as readonly Stage[]).includes(s.stage)).reduce((a, s) => a + s.kgCo2e, 0);
      lineTotals[g.key] += kg;
      if (kg === 0) continue;
      const parts = splitByShares(kg, shares.map((s) => s.share));
      shares.forEach((s, i) => {
        const row = rows.get(s.storey.key) ?? { ...s.storey, groups: emptyGroups(), total: 0, lines: 0 };
        row.groups[g.key] += parts[i];
        rows.set(s.storey.key, row);
      });
    }
    for (const s of shares) {
      const row = rows.get(s.storey.key) ?? { ...s.storey, groups: emptyGroups(), total: 0, lines: 0 };
      row.lines += 1;
      rows.set(s.storey.key, row);
    }
  }
  const sorted = sortStoreys([...rows.values()], (r) => r);
  for (const g of STOREY_GROUPS) {
    const given = targets?.[g.key];
    // A target only absorbs float-order noise; a real mismatch is not hidden.
    const close = given !== undefined && Math.abs(given - lineTotals[g.key]) <= 1e-9 * Math.max(1, Math.abs(given));
    const target = close ? given : lineTotals[g.key];
    const fixed = balance(sorted.map((r) => r.groups[g.key]), target);
    sorted.forEach((r, i) => (r.groups[g.key] = fixed[i]));
  }
  for (const r of sorted) r.total = sum(STOREY_GROUPS.map((g) => r.groups[g.key]));
  return sorted;
}
