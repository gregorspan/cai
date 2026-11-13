/**
 * Completeness checks across the variants of a project (#23, part 6). Pure and tested.
 * Warns when variants are assessed with different boundaries or data quality, and when the
 * missing data could change which variant is lower (or, with a long-term assessment, the
 * break-even year).
 */
import { COMPARISON } from './config';
import type { CompletenessSummary } from './detect';

export type CompareVariant = { id: number; name: string; summary: CompletenessSummary };

export type ComparisonWarning = {
  kind: 'ranking' | 'boundary' | 'data_quality' | 'long_term';
  severity: 'high' | 'medium';
  text: string;
};

const t = (kg: number) => `${(kg / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} t`;

/** Smallest A1-A3 gap (kg) between this variant's counted total and any other's; null with fewer than two. */
export function comparisonGap(selfKg: number, othersKg: number[]): number | null {
  if (!othersKg.length) return null;
  return Math.min(...othersKg.map((o) => Math.abs(o - selfKg)));
}

/** Plausible [low, high] of each variant's total including what is not counted; null high when anything is unknown. */
export function plausibleTotal(s: CompletenessSummary): { low: number; high: number | null } {
  const low = s.gwp.countedKg + s.gwp.estimatedMissing.lowKg;
  const high = s.gwp.unknownItems > 0 ? null : s.gwp.countedKg + s.gwp.estimatedMissing.highKg;
  return { low, high };
}

export function compareCompleteness(variants: CompareVariant[]): ComparisonWarning[] {
  if (variants.length < 2) return [];
  const out: ComparisonWarning[] = [];
  const ranked = [...variants].sort((a, b) => a.summary.gwp.countedKg - b.summary.gwp.countedKg);
  const best = ranked[0];
  const bestRange = plausibleTotal(best.summary);

  // Ranking: could the missing data make another variant lower than the current best?
  for (const other of ranked.slice(1)) {
    const o = plausibleTotal(other.summary);
    if (bestRange.high === null || o.high === null) {
      const unknown = [best, other].filter((v) => v.summary.gwp.unknownItems > 0).map((v) => `${v.name} (${v.summary.gwp.unknownItems})`);
      out.push({
        kind: 'ranking',
        severity: 'high',
        text: `${best.name} is lower than ${other.name} on counted data, but parts of ${unknown.join(' and ')} cannot be estimated, so the order cannot be confirmed yet.`,
      });
    } else if (bestRange.high >= o.low) {
      out.push({
        kind: 'ranking',
        severity: 'high',
        text: `Missing data could change the order: ${best.name} could reach ${t(bestRange.high)} and ${other.name} could be as low as ${t(o.low)} CO₂e (A1–A3).`,
      });
    }
  }

  // Boundaries: same stage scope and the same declared stages.
  const missingSets = new Set(variants.map((v) => v.summary.stagesMissing.join(',')));
  if (missingSets.size > 1) {
    out.push({
      kind: 'boundary',
      severity: 'medium',
      text: `The variants do not declare the same life-cycle stages (${variants.map((v) => `${v.name}: ${v.summary.stagesMissing.length ? `missing ${v.summary.stagesMissing.join(', ')}` : 'all A–C'}`).join('; ')}), so A–C totals are not on the same boundary.`,
    });
  }
  const elementSources = new Set(variants.map((v) => v.summary.elements.source));
  if (elementSources.size > 1) {
    out.push({ kind: 'boundary', severity: 'medium', text: 'Some variants have an IFC model and others do not, so element coverage is not checked the same way.' });
  }

  // Data quality: share of the counted GWP that rests on verified data.
  const shares = variants.map((v) => ({ v, pct: v.summary.gwp.countedKg > 0 ? (v.summary.gwp.verifiedKg / v.summary.gwp.countedKg) * 100 : 0 }));
  const hi = Math.max(...shares.map((s) => s.pct));
  const lo = Math.min(...shares.map((s) => s.pct));
  if (hi - lo > COMPARISON.verifiedShareGapPct) {
    out.push({
      kind: 'data_quality',
      severity: 'medium',
      text: `Data quality differs: verified share of the counted GWP ranges from ${lo.toFixed(0)} % to ${hi.toFixed(0)} % (${shares.map((s) => `${s.v.name} ${s.pct.toFixed(0)} %`).join(', ')}).`,
    });
  }

  // Long-term: cumulative GWP and break-even need service life and operational energy.
  const lt = variants.map((v) => v.summary.longTerm.status);
  if (lt.every((s) => s === 'not_applicable')) {
    out.push({ kind: 'long_term', severity: 'medium', text: 'Only embodied carbon is compared. Cumulative GWP and a break-even year need service lives and operational energy, which are not assessed yet.' });
  } else if (lt.some((s) => s !== 'complete')) {
    out.push({ kind: 'long_term', severity: 'high', text: `Long-term inputs are missing for ${variants.filter((v) => v.summary.longTerm.status !== 'complete').map((v) => v.name).join(', ')}; the variant with the lower cumulative GWP and the break-even year could change.` });
  }
  return out;
}
