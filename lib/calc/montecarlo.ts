/**
 * Monte Carlo uncertainty for variant totals (#8). Pure functions, no I/O.
 *
 * Every run multiplies each uncertain input by a factor drawn from a symmetric triangular
 * distribution on [1 − h, 1 + h] (mode 1), with the half-width h taken from the settings in
 * `./uncertainty`: the line's quantity (by quantity source), the EPD's stage values (by data
 * quality) and the conversion inputs (density, thickness). The perturbed line is then calculated
 * by the engine's own `computeLine`, so the formula and unit conversion are never duplicated here.
 *
 * Draws are counter-based: the factor for an input in run r is a hash of (seed, r, input key).
 * The same seed therefore always gives the same result, and an input shared by two variants
 * (the same EPD, or the same EPD's density) gets the same draw in both in every run, which is
 * what makes the pairwise "X is lower than Y in 97 % of runs" comparison fair.
 *
 * The set of counted lines is fixed by the deterministic calculation: a run only changes values,
 * never which lines are in the total.
 */
import {
  computeLine,
  computeVariant,
  STAGE_GROUPS,
  STAGES,
  TOTAL_STAGES,
  type EngineEpd,
  type EngineLayer,
  type EngineLine,
  type Stage,
  type StageGroupKey,
} from './engine';
import {
  DEFAULT_UNCERTAINTY,
  MONTE_CARLO_RUNS,
  MONTE_CARLO_SEED,
  epdQualityClass,
  quantityHalfWidth,
  type UncertaintySettings,
} from './uncertainty';
import type { QuantitySource } from '../import/quantity-source';

/**
 * Where each quantity came from (#18), by line item id and by layer id. The engine never reads
 * the quantity source, so it is passed next to the lines; a missing entry gets the Excel range.
 */
export type QuantitySources = { lines?: Record<number, QuantitySource>; layers?: Record<number, QuantitySource> };

export type McVariantInput = { key: string; lines: EngineLine[]; quantitySources?: QuantitySources };

export type McOptions = {
  runs?: number;
  seed?: number;
  settings?: UncertaintySettings;
};

/** Distribution of one total over all runs, in kg CO₂e. */
export type McSummary = {
  /** the engine's deterministic total (no perturbation) */
  deterministic: number;
  mean: number;
  median: number;
  p5: number;
  p95: number;
};

export type McVariantResult = {
  key: string;
  a1a3: McSummary;
  aToC: McSummary;
  byStageGroup: Record<StageGroupKey, McSummary>;
};

/** Pairwise comparison on the same draws: share of runs (0–1) in which one variant is strictly lower. */
export type McPair = {
  a: string;
  b: string;
  a1a3: { aLower: number; bLower: number };
  aToC: { aLower: number; bLower: number };
};

export type MonteCarloResult = {
  runs: number;
  seed: number;
  settings: UncertaintySettings;
  variants: McVariantResult[];
  pairs: McPair[];
};

// ---------------------------------------------------------------------------------------------
// Seeded, counter-based random numbers

/** FNV-1a, 32 bit. */
export function hashKey(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** 32-bit integer finalizer (lowbias32). */
function mix32(x: number): number {
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return x >>> 0;
}

/** Uniform number in (0, 1) for one input key in one run; depends only on (seed, run, key). */
export function uniform(seed: number, run: number, keyHash: number): number {
  const a = mix32((keyHash ^ mix32(seed >>> 0)) >>> 0);
  const b = mix32((a + Math.imul(run + 1, 0x9e3779b9)) >>> 0);
  return (b + 0.5) / 4294967296;
}

/** Inverse CDF of the symmetric triangular distribution on [1 − h, 1 + h] with mode 1. */
export function triangularFactor(u: number, h: number): number {
  if (h === 0) return 1;
  return u < 0.5 ? 1 - h + h * Math.sqrt(2 * u) : 1 + h - h * Math.sqrt(2 * (1 - u));
}

// ---------------------------------------------------------------------------------------------
// Inputs

type Draw = { hash: number; h: number };
const draw = (key: string, h: number): Draw => ({ hash: hashKey(key), h });

const epdKey = (e: EngineEpd) => (e.id != null ? `id:${e.id}` : `${e.source}:${e.externalId}`);

type PreparedPart = {
  quantity: Draw;
  epd: Draw | null;
  epdDensity: Draw | null;
  lineDensity: Draw;
  thickness: Draw;
};

type PreparedLine = {
  line: EngineLine;
  own: PreparedPart;
  layers: PreparedPart[] | null;
};

function preparePart(
  scope: string,
  part: Pick<EngineLine, 'match'>,
  source: QuantitySource | undefined,
  s: UncertaintySettings
): PreparedPart {
  const epd = part.match?.epd ?? null;
  return {
    quantity: draw(`q|${scope}`, quantityHalfWidth(source, s)),
    // Shared inputs are keyed by the EPD alone, so every line and variant using it gets the same draw.
    epd: epd ? draw(`epd|${epdKey(epd)}`, s.epd[epdQualityClass(epd.qualityFlags)]) : null,
    epdDensity: epd ? draw(`rho-epd|${epdKey(epd)}`, s.conversion) : null,
    lineDensity: draw(`rho|${scope}`, s.conversion),
    thickness: draw(`t|${scope}`, s.conversion),
  };
}

function factor(d: Draw | null, seed: number, run: number): number {
  return d && d.h !== 0 ? triangularFactor(uniform(seed, run, d.hash), d.h) : 1;
}

function perturbEpd(epd: EngineEpd, mValue: number, mDensity: number): EngineEpd {
  if (mValue === 1 && mDensity === 1) return epd;
  const stages: Partial<Record<Stage, number>> = {};
  for (const [k, v] of Object.entries(epd.stages) as [Stage, number][]) stages[k] = v * mValue;
  return { ...epd, stages, densityKgM3: epd.densityKgM3 === null ? null : epd.densityKgM3 * mDensity };
}

function perturbPart<T extends EngineLine | EngineLayer>(part: T, p: PreparedPart, seed: number, run: number): T {
  const epd = part.match?.epd ?? null;
  const thickness = part.thicknessM ?? null;
  const density = part.densityKgM3 ?? null;
  return {
    ...part,
    quantity: part.quantity * factor(p.quantity, seed, run),
    thicknessM: thickness === null ? null : thickness * factor(p.thickness, seed, run),
    densityKgM3: density === null ? null : density * factor(p.lineDensity, seed, run),
    match:
      part.match && epd
        ? { ...part.match, epd: perturbEpd(epd, factor(p.epd, seed, run), factor(p.epdDensity, seed, run)) }
        : part.match,
  };
}

// ---------------------------------------------------------------------------------------------
// Statistics

/** Percentile with linear interpolation between closest ranks; `sorted` must be ascending. */
export function percentile(sorted: ArrayLike<number>, p: number): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const pos = (n - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function summarize(samples: Float64Array, deterministic: number): McSummary {
  const sorted = Float64Array.from(samples).sort();
  // Running mean: exact when every sample is the same (zero uncertainty), unlike sum / n.
  let mean = 0;
  samples.forEach((v, i) => {
    mean += (v - mean) / (i + 1);
  });
  return {
    deterministic,
    mean: samples.length ? mean : deterministic,
    median: percentile(sorted, 0.5),
    p5: percentile(sorted, 0.05),
    p95: percentile(sorted, 0.95),
  };
}

function shareLower(a: Float64Array, b: Float64Array): { aLower: number; bLower: number } {
  let aLower = 0;
  let bLower = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i]) aLower++;
    else if (b[i] < a[i]) bLower++;
  }
  return { aLower: a.length ? aLower / a.length : 0, bLower: a.length ? bLower / a.length : 0 };
}

// ---------------------------------------------------------------------------------------------
// Simulation

const STAGE_INDEX = new Map(STAGES.map((s, i) => [s, i]));

/**
 * Runs the simulation for one or more variants with the same draws for shared inputs.
 * With every range at zero, each run equals the deterministic total exactly.
 */
export function runMonteCarlo(inputs: McVariantInput[], opts: McOptions = {}): MonteCarloResult {
  const runs = Math.max(1, Math.floor(opts.runs ?? MONTE_CARLO_RUNS));
  const seed = Math.floor(opts.seed ?? MONTE_CARLO_SEED);
  const settings = opts.settings ?? DEFAULT_UNCERTAINTY;
  const groupStages = STAGE_GROUPS.map((g) => (g.stages as readonly Stage[]).map((s) => STAGE_INDEX.get(s)!));
  const totalStages = TOTAL_STAGES.map((s) => STAGE_INDEX.get(s)!);
  const a1a3Index = STAGE_INDEX.get('A1-A3')!;

  const samples = inputs.map((input) => {
    const det = computeVariant(input.lines);
    const src = input.quantitySources;
    // Same order as computeVariant, so a zero-uncertainty run sums in the same order.
    const sorted = [...input.lines].sort((a, b) => a.rowIndex - b.rowIndex || a.lineItemId - b.lineItemId);
    const counted: PreparedLine[] = sorted
      .filter((_, i) => det.lines[i].included)
      .map((line) => {
        const scope = `${input.key}|${line.lineItemId}`;
        return {
          line,
          own: preparePart(scope, line, src?.lines?.[line.lineItemId], settings),
          layers: line.layers?.length
            ? line.layers.map((l) => preparePart(`${scope}|layer:${l.layerId}`, l, src?.layers?.[l.layerId], settings))
            : null,
        };
      });

    const a1a3 = new Float64Array(runs);
    const aToC = new Float64Array(runs);
    const groups = STAGE_GROUPS.map(() => new Float64Array(runs));
    const byStage = new Float64Array(STAGES.length);
    for (let run = 0; run < runs; run++) {
      byStage.fill(0);
      for (const c of counted) {
        const line: EngineLine = c.layers
          ? { ...c.line, layers: c.line.layers!.map((l, i) => perturbPart(l, c.layers![i], seed, run)) }
          : perturbPart(c.line, c.own, seed, run);
        for (const st of computeLine(line).stages) byStage[STAGE_INDEX.get(st.stage)!] += st.kgCo2e;
      }
      a1a3[run] = byStage[a1a3Index];
      aToC[run] = totalStages.reduce((a, i) => a + byStage[i], 0);
      groupStages.forEach((idx, g) => {
        groups[g][run] = idx.reduce((a, i) => a + byStage[i], 0);
      });
    }

    const result: McVariantResult = {
      key: input.key,
      a1a3: summarize(a1a3, det.totals['A1-A3']),
      aToC: summarize(aToC, det.totals['A-C_declared']),
      byStageGroup: Object.fromEntries(
        STAGE_GROUPS.map((g, i) => [g.key, summarize(groups[i], det.byStageGroup[g.key])])
      ) as Record<StageGroupKey, McSummary>,
    };
    return { result, a1a3, aToC };
  });

  const pairs: McPair[] = [];
  for (let i = 0; i < samples.length; i++) {
    for (let j = i + 1; j < samples.length; j++) {
      pairs.push({
        a: samples[i].result.key,
        b: samples[j].result.key,
        a1a3: shareLower(samples[i].a1a3, samples[j].a1a3),
        aToC: shareLower(samples[i].aToC, samples[j].aToC),
      });
    }
  }

  return { runs, seed, settings, variants: samples.map((s) => s.result), pairs };
}

/**
 * Plain-language pairwise result, e.g. "Timber is lower than Concrete in 97 % of 5,000 runs".
 * Uses the share of runs in which `winner` is strictly lower.
 */
export function pairSentence(pair: McPair, metric: 'a1a3' | 'aToC', names: Record<string, string>, runs: number): { winner: string; loser: string; share: number; text: string } {
  const { aLower, bLower } = pair[metric];
  const aWins = aLower >= bLower;
  const winner = aWins ? pair.a : pair.b;
  const loser = aWins ? pair.b : pair.a;
  const share = aWins ? aLower : bLower;
  const pct = Math.round(share * 100);
  return {
    winner,
    loser,
    share,
    text: `${names[winner] ?? winner} is lower than ${names[loser] ?? loser} in ${pct}% of ${runs.toLocaleString('en-US')} runs`,
  };
}

/** [below, above] distances from `value` to P5 and P95, never negative (error-bar offsets). */
export function rangeOffsets(s: McSummary, value: number): [number, number] {
  return [Math.max(0, value - s.p5), Math.max(0, s.p95 - value)];
}
