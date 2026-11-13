/**
 * Swap filters for the optimizer (#6): where the alternative is made and whether its EPD is
 * valid, plus a fair comparison that counts transport (A4) when both EPDs declare it.
 * Pure; dates are ISO strings so tests can pin "today".
 */
import type { LineResult } from '@/lib/calc/engine';
import { daysValid, isEpdValid } from '@/lib/epd/quality';

export const SLOVENIA = 'SI';
/** Countries bordering Slovenia. */
export const SI_NEIGHBOURS = ['AT', 'IT', 'HU', 'HR'] as const;

export type OriginFilter = {
  /** Only manufacturers in Slovenia (default on) */
  slovenianOnly: boolean;
  /** With slovenianOnly: also allow AT, IT, HU, HR */
  includeNeighbours: boolean;
};
export const DEFAULT_ORIGIN_FILTER: OriginFilter = { slovenianOnly: true, includeNeighbours: false };

/** Countries an alternative may come from; null = any country. */
export function allowedCountries(f: OriginFilter): string[] | null {
  if (!f.slovenianOnly) return null;
  return f.includeNeighbours ? [SLOVENIA, ...SI_NEIGHBOURS] : [SLOVENIA];
}

export type ExclusionReason = 'country' | 'country_unknown' | 'expired' | 'validity_unknown';

/**
 * Whether an alternative may be proposed. "Valid EPD only" is always on: `valid_until` must be
 * today or later; an EPD without a validity date is excluded too, because it cannot be shown valid.
 */
export function swapEligibility(
  alt: { manufacturerCountry?: string | null; validUntil?: string | null },
  f: OriginFilter,
  today: string
): { ok: true } | { ok: false; reason: ExclusionReason } {
  const valid = isEpdValid(alt.validUntil, today);
  if (valid === null) return { ok: false, reason: 'validity_unknown' };
  if (!valid) return { ok: false, reason: 'expired' };
  const allowed = allowedCountries(f);
  if (allowed) {
    if (!alt.manufacturerCountry) return { ok: false, reason: 'country_unknown' };
    if (!allowed.includes(alt.manufacturerCountry)) return { ok: false, reason: 'country' };
  }
  return { ok: true };
}

const stageKg = (l: LineResult, stage: 'A1-A3' | 'A4') => l.stages.find((s) => s.stage === stage)?.kgCo2e ?? null;

/**
 * Compares a material group before and after a swap. Transport (A4) is added on both sides only
 * when every line declares A4 with the current EPD *and* with the alternative; otherwise both
 * sides are A1-A3, so an EPD is never penalised for declaring transport the other one leaves out.
 * Returns null when a line has no A1-A3 value.
 */
export function compareGroup(current: LineResult[], alternative: LineResult[]): { currentKg: number; alternativeKg: number; transportCounted: boolean } | null {
  const sum = (ls: LineResult[], withA4: boolean) => {
    let t = 0;
    for (const l of ls) {
      const a = stageKg(l, 'A1-A3');
      if (a === null) return null;
      t += a + (withA4 ? stageKg(l, 'A4')! : 0);
    }
    return t;
  };
  const withA4 = [...current, ...alternative].every((l) => stageKg(l, 'A4') !== null);
  const c = sum(current, withA4);
  const a = sum(alternative, withA4);
  if (c === null || a === null) return null;
  return { currentKg: c, alternativeKg: a, transportCounted: withA4 };
}

export { daysValid };
