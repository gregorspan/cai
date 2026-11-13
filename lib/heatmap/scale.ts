/**
 * Sequential colour scale and legend bins for the 3D heatmap (issue #9). Pure, no three.js.
 *
 * Bins are quantiles of the non-negative values (each bin holds about the same number of
 * elements), because a few large slabs would otherwise push every wall into the lightest colour.
 * Every bin's range is the actual min–max of its members, so the legend never claims a value no
 * element has. Values below zero (biogenic uptake in timber with A1–A3 selected) get their own
 * colour; null (unmatched) is grey.
 */

/** Light (little carbon) → dark red (most). */
export const HEAT_RAMP = ['#fdecc8', '#f6b35c', '#eb6834', '#b8401b', '#7a2410'] as const;
/** Net-negative elements (more biogenic uptake than emissions in the selected stages). */
export const NEGATIVE_COLOR = '#1baf7a';
/** Elements with no value: no counted line, or per m³ without a volume. */
export const UNMATCHED_COLOR = '#d9d8d3';

export type LegendBin = { min: number; max: number; color: string; count: number };

export type HeatScale = {
  bins: LegendBin[];
  /** elements below zero, or null if there are none */
  negative: { min: number; max: number; color: string; count: number } | null;
  unmatched: { color: string; count: number };
  colorFor: (v: number | null) => string;
};

/** Ramp colours for `k` bins, spread from lightest to darkest. */
export function rampColors(k: number): string[] {
  const n = HEAT_RAMP.length;
  if (k <= 0) return [];
  if (k === 1) return [HEAT_RAMP[Math.floor(n / 2)]];
  return Array.from({ length: k }, (_, i) => HEAT_RAMP[Math.round((i * (n - 1)) / (k - 1))]);
}

export function buildScale(values: (number | null)[], binCount = HEAT_RAMP.length): HeatScale {
  const finite = values.filter((v): v is number => v !== null && Number.isFinite(v));
  const nonNeg = finite.filter((v) => v >= 0).sort((a, b) => a - b);
  const neg = finite.filter((v) => v < 0);
  const k = Math.max(1, Math.min(binCount, HEAT_RAMP.length));

  // Upper edges at the quantiles, deduplicated (many equal values collapse bins).
  const n = nonNeg.length;
  const edges = n ? [...new Set(Array.from({ length: k }, (_, i) => nonNeg[Math.max(0, Math.ceil(((i + 1) * n) / k) - 1)]))] : [];
  const members: number[][] = edges.map(() => []);
  for (const v of nonNeg) members[edges.findIndex((e) => v <= e)].push(v);
  const filled = members.filter((m) => m.length);
  const colors = rampColors(filled.length);
  const bins: LegendBin[] = filled.map((m, i) => ({ min: m[0], max: m[m.length - 1], color: colors[i], count: m.length }));

  const colorFor = (v: number | null) => {
    if (v === null || !Number.isFinite(v)) return UNMATCHED_COLOR;
    if (v < 0) return NEGATIVE_COLOR;
    if (!bins.length) return UNMATCHED_COLOR;
    return (bins.find((b) => v <= b.max) ?? bins[bins.length - 1]).color;
  };

  return {
    bins,
    negative: neg.length ? { min: Math.min(...neg), max: Math.max(...neg), color: NEGATIVE_COLOR, count: neg.length } : null,
    unmatched: { color: UNMATCHED_COLOR, count: values.length - finite.length },
    colorFor,
  };
}
