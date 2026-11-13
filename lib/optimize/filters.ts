/**
 * Pure filters and comparison rules for the swap recommender (#6). No I/O.
 *   - supplier filter: Slovenian manufacturers only (default), optionally plus neighbouring countries
 *   - EPD validity: valid_until ≥ today (always applied to proposed EPDs)
 *   - A4 transport: counted only when both sides of a swap declare it, so the comparison is fair
 */
import type { LineResult } from '@/lib/calc/engine';

export const HOME_COUNTRY = 'SI';
/** Countries bordering Slovenia. */
export const NEIGHBOUR_COUNTRIES = ['AT', 'IT', 'HR', 'HU'] as const;

export const COUNTRY_NAMES: Record<string, string> = {
  SI: 'Slovenia',
  AT: 'Austria',
  IT: 'Italy',
  HR: 'Croatia',
  HU: 'Hungary',
  DE: 'Germany',
};
export const countryLabel = (code: string | null | undefined) => (code ? COUNTRY_NAMES[code] ?? code : 'unknown country');

export type SupplierFilter = {
  /** keep only manufacturers based in Slovenia (default true) */
  slovenianOnly: boolean;
  /** with slovenianOnly: also keep AT, IT, HR, HU */
  includeNeighbours: boolean;
};
export const DEFAULT_SUPPLIER_FILTER: SupplierFilter = { slovenianOnly: true, includeNeighbours: false };

/** Countries a proposed product may come from; null = any country (filter off). */
export function allowedCountries(f: SupplierFilter): string[] | null {
  if (!f.slovenianOnly) return null;
  return f.includeNeighbours ? [HOME_COUNTRY, ...NEIGHBOUR_COUNTRIES] : [HOME_COUNTRY];
}

/** A manufacturer with an unknown country never passes an active country filter. */
export function passesSupplierFilter(country: string | null | undefined, f: SupplierFilter): boolean {
  const allowed = allowedCountries(f);
  if (!allowed) return true;
  return !!country && allowed.includes(country.toUpperCase());
}

const DAY_MS = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

function utcDay(d: string | Date): number | null {
  if (d instanceof Date) return Number.isNaN(d.getTime()) ? null : Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const m = ISO_DATE.exec(d.trim());
  if (!m) return null;
  const [y, mo, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, day);
  const back = new Date(t);
  // Reject impossible dates such as 2030-02-31 instead of rolling them over.
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== day) return null;
  return t;
}

/** Today's date as YYYY-MM-DD (UTC), for the validity filter. */
export const todayIso = (now = new Date()) => now.toISOString().slice(0, 10);

export type EpdValidity = {
  /** valid_until ≥ today; false when the date is missing or unreadable */
  valid: boolean;
  validUntil: string | null;
  /** whole days from today to valid_until (0 = last valid day, negative = expired); null when unknown */
  daysLeft: number | null;
  /** "valid for 2 years 3 months", "expires today", "expired 5 days ago", "validity unknown" */
  label: string;
};

export function epdValidity(validUntil: string | null | undefined, today: string | Date = new Date()): EpdValidity {
  const end = validUntil ? utcDay(validUntil) : null;
  const start = utcDay(today);
  if (end === null || start === null) return { valid: false, validUntil: validUntil ?? null, daysLeft: null, label: 'validity unknown' };
  const daysLeft = Math.round((end - start) / DAY_MS);
  return { valid: daysLeft >= 0, validUntil: validUntil!.slice(0, 10), daysLeft, label: validityLabel(daysLeft) };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Human-readable remaining validity, from whole days. Months are counted as 30.44 days. */
export function validityLabel(daysLeft: number): string {
  if (daysLeft < 0) return `expired ${plural(-daysLeft, 'day')} ago`;
  if (daysLeft === 0) return 'expires today';
  if (daysLeft < 62) return `valid for ${plural(daysLeft, 'more day')}`;
  const months = Math.floor(daysLeft / 30.44);
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (!years) return `valid for ${plural(months, 'more month')}`;
  return `valid for ${plural(years, 'more year')}${rest ? ` ${plural(rest, 'month')}` : ''}`;
}

export type CandidateInfo = { country: string | null; validUntil: string | null };
export type RejectReason = 'country' | 'expired' | 'validity_unknown';

/** Deterministic pre-filter for swap candidates; returns null when the candidate passes. */
export function rejectCandidate(c: CandidateInfo, f: SupplierFilter, today: string | Date = new Date()): RejectReason | null {
  const v = epdValidity(c.validUntil, today);
  if (v.daysLeft === null) return 'validity_unknown';
  if (!v.valid) return 'expired';
  if (!passesSupplierFilter(c.country, f)) return 'country';
  return null;
}

export type FilterSummary = Record<RejectReason, number> & { kept: number };

export function filterCandidates<T>(
  items: T[],
  info: (t: T) => CandidateInfo,
  f: SupplierFilter,
  today: string | Date = new Date()
): { kept: T[]; summary: FilterSummary } {
  const summary: FilterSummary = { kept: 0, country: 0, expired: 0, validity_unknown: 0 };
  const kept: T[] = [];
  for (const it of items) {
    const r = rejectCandidate(info(it), f, today);
    if (r) summary[r] += 1;
    else {
      kept.push(it);
      summary.kept += 1;
    }
  }
  return { kept, summary };
}

export type ComparisonBasis = 'A1-A3' | 'A1-A3+A4';

export type SwapComparison = {
  basis: ComparisonBasis;
  currentKg: number;
  alternativeKg: number;
  /** why A4 was or was not counted */
  note: string;
};

const stageKg = (l: LineResult, stage: 'A1-A3' | 'A4') => l.stages.find((s) => s.stage === stage)?.kgCo2e;

/**
 * Compares the current lines with the same lines recalculated with the alternative EPD.
 * A4 (transport to site, as declared in the EPD) is added on both sides only when every line on
 * both sides declares it; otherwise both sides are compared on A1-A3 alone. Lines must be
 * included results (A1-A3 present); returns null otherwise.
 */
export function compareSwap(current: LineResult[], alternative: LineResult[]): SwapComparison | null {
  if (!current.length || current.length !== alternative.length) return null;
  if ([...current, ...alternative].some((l) => !l.included || l.a1a3 === null)) return null;
  const sum = (ls: LineResult[], stage: 'A1-A3' | 'A4') => ls.reduce((a, l) => a + (stageKg(l, stage) ?? 0), 0);
  const declaresA4 = (ls: LineResult[]) => ls.every((l) => stageKg(l, 'A4') !== undefined);
  const curA4 = declaresA4(current);
  const altA4 = declaresA4(alternative);
  const a1a3Cur = sum(current, 'A1-A3');
  const a1a3Alt = sum(alternative, 'A1-A3');
  if (curA4 && altA4) {
    return {
      basis: 'A1-A3+A4',
      currentKg: a1a3Cur + sum(current, 'A4'),
      alternativeKg: a1a3Alt + sum(alternative, 'A4'),
      note: 'A4 transport counted on both sides (declared in both EPDs).',
    };
  }
  const missing = !curA4 && !altA4 ? 'neither EPD declares' : !curA4 ? 'the current EPD does not declare' : 'the proposed EPD does not declare';
  return { basis: 'A1-A3', currentKg: a1a3Cur, alternativeKg: a1a3Alt, note: `A1-A3 only: ${missing} A4 transport.` };
}
