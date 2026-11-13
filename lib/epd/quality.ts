/**
 * EPD data-quality flags that depend on the date they are read (#4).
 * Normalizers store flags that never change (`en15804_a1`, `no_gwp_split`, `link_average`, …);
 * `expired` is recomputed here against today, because an EPD that was valid when fetched
 * expires later without being fetched again.
 */

/** Flags that make an EPD less fit for a comparison; the UI shows them as warnings. */
export const WARNING_FLAGS = [
  'expired',
  'en15804_a1',
  'no_gwp_split',
  'gwp_split_inconsistent',
  'link_average',
  'generic_dataset',
  'representative_dataset',
] as const;

/** Values that are not product-specific (industry average, generic or representative dataset). */
export const GENERIC_FLAGS = ['link_average', 'generic_dataset', 'representative_dataset'] as const;

/** Today as an ISO date (YYYY-MM-DD, UTC). */
export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** true = valid on `today`, false = expired, null = no (parseable) expiry date. */
export function isEpdValid(validUntil: string | null | undefined, today: string): boolean | null {
  const d = /^\d{4}-\d{2}-\d{2}/.exec(validUntil ?? '')?.[0];
  if (!d) return null;
  return d >= today;
}

/** Whole days from `today` until `validUntil` (negative when expired), null when unknown. */
export function daysValid(validUntil: string | null | undefined, today: string): number | null {
  const d = /^\d{4}-\d{2}-\d{2}/.exec(validUntil ?? '')?.[0];
  if (!d) return null;
  return Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/**
 * Stored flags with `expired` brought up to date: added when `validUntil` is before `today`,
 * removed when the date says it is still valid. Without a date the stored flag is kept.
 */
export function currentQualityFlags(flags: readonly string[], validUntil: string | null | undefined, today: string): string[] {
  const valid = isEpdValid(validUntil, today);
  const out = flags.filter((f) => valid === null || f !== 'expired');
  if (valid === false && !out.includes('expired')) out.push('expired');
  return [...new Set(out)].sort();
}

/** The warning flags among `flags`, in WARNING_FLAGS order. */
export function qualityWarnings(flags: readonly string[]): string[] {
  return WARNING_FLAGS.filter((f) => flags.includes(f));
}

export function isGenericEpd(flags: readonly string[]): boolean {
  return GENERIC_FLAGS.some((f) => flags.includes(f));
}
