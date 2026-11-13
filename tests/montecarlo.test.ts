import { describe, expect, it } from 'vitest';
import { computeVariant, type EngineEpd, type EngineLine } from '@/lib/calc/engine';
import { pairSentence, percentile, rangeOffsets, runMonteCarlo, triangularFactor, uniform } from '@/lib/calc/montecarlo';
import {
  DEFAULT_UNCERTAINTY,
  ZERO_UNCERTAINTY,
  epdQualityClass,
  quantityHalfWidth,
  resolveUncertainty,
  uncertaintyFromCookie,
  type UncertaintySettings,
} from '@/lib/calc/uncertainty';
import { concreteVariantLines } from './helpers';

const concrete: EngineEpd = {
  id: 1, source: 'quarry', externalId: '2432:2935', productName: 'Beton C25/30',
  declaredUnit: 'm3', declaredUnitAmount: 1, densityKgM3: null,
  stages: { 'A1-A3': 241, C3: 3.61, D: -9.33 },
};
const timber: EngineEpd = {
  id: 2, source: 'quarry', externalId: 't', productName: 'CLT',
  declaredUnit: 'kg', declaredUnitAmount: 1, densityKgM3: 470,
  stages: { 'A1-A3': 0.25, C3: 0.05 },
};
const eps: EngineEpd = {
  id: 3, source: 'quarry', externalId: 'e', productName: 'EPS',
  declaredUnit: 'kg', declaredUnitAmount: 1, densityKgM3: 20,
  stages: { 'A1-A3': 3.3 },
};

const line = (over: Partial<EngineLine> & { epd?: EngineEpd }): EngineLine => ({
  lineItemId: over.lineItemId ?? 1,
  rowIndex: over.rowIndex ?? over.lineItemId ?? 1,
  description: 'x',
  materialText: over.materialText ?? 'material',
  quantity: over.quantity ?? 10,
  unit: over.unit ?? 'm3',
  thicknessM: over.thicknessM ?? null,
  densityKgM3: over.densityKgM3 ?? null,
  match: { status: 'confirmed', confidence: 1, epd: over.epd ?? concrete },
  ...(over.layers ? { layers: over.layers } : {}),
});

const only = (patch: Partial<UncertaintySettings>): UncertaintySettings => ({ ...ZERO_UNCERTAINTY, ...patch });

describe('seeded generator and triangular draws', () => {
  it('gives the same number for the same seed, run and key', () => {
    expect(uniform(7, 3, 12345)).toBe(uniform(7, 3, 12345));
    expect(uniform(7, 3, 12345)).not.toBe(uniform(8, 3, 12345));
    expect(uniform(7, 3, 12345)).not.toBe(uniform(7, 4, 12345));
  });

  it('keeps triangular factors inside [1 − h, 1 + h] with the mode at 1', () => {
    const h = 0.2;
    const xs = Array.from({ length: 20000 }, (_, i) => triangularFactor(uniform(1, i, 99), h)).sort((a, b) => a - b);
    expect(xs[0]).toBeGreaterThanOrEqual(1 - h);
    expect(xs[xs.length - 1]).toBeLessThanOrEqual(1 + h);
    expect(percentile(xs, 0.5)).toBeCloseTo(1, 2);
    // Symmetric triangular: P5 = 1 − h + h·√0.1
    expect(percentile(xs, 0.05)).toBeCloseTo(1 - h + h * Math.sqrt(0.1), 2);
    expect(triangularFactor(0.3, 0)).toBe(1);
    expect(triangularFactor(0.5, 0.1)).toBe(1);
  });
});

describe('runMonteCarlo', () => {
  it('a seeded run is reproducible', async () => {
    const lines = await concreteVariantLines();
    const a = runMonteCarlo([{ key: 'concrete', lines }], { runs: 500, seed: 42 });
    const b = runMonteCarlo([{ key: 'concrete', lines }], { runs: 500, seed: 42 });
    expect(b).toEqual(a);
    const c = runMonteCarlo([{ key: 'concrete', lines }], { runs: 500, seed: 43 });
    expect(c.variants[0].a1a3.p95).not.toBe(a.variants[0].a1a3.p95);
  });

  it('with zero uncertainty every run equals the deterministic total', async () => {
    const lines = await concreteVariantLines();
    const det = computeVariant(lines);
    const mc = runMonteCarlo([{ key: 'concrete', lines }], { runs: 50, settings: ZERO_UNCERTAINTY });
    const v = mc.variants[0];
    expect(det.totals['A1-A3']).toBeGreaterThan(0);
    for (const s of [v.a1a3.p5, v.a1a3.median, v.a1a3.p95, v.a1a3.mean, v.a1a3.deterministic]) expect(s).toBe(det.totals['A1-A3']);
    for (const s of [v.aToC.p5, v.aToC.median, v.aToC.p95]) expect(s).toBe(det.totals['A-C_declared']);
    for (const [k, s] of Object.entries(v.byStageGroup)) expect(s.median).toBe(det.byStageGroup[k as keyof typeof det.byStageGroup]);
  });

  it('with zero uncertainty a layered line also equals the deterministic total', () => {
    const layered = line({
      lineItemId: 1, unit: 'm2', quantity: 100,
      layers: [
        { layerId: 11, layerIndex: 1, materialText: 'AB', quantity: 20, unit: 'm3', match: { status: 'confirmed', confidence: 1, epd: concrete } },
        { layerId: 12, layerIndex: 2, materialText: 'EPS', quantity: 15, unit: 'm3', match: { status: 'confirmed', confidence: 1, epd: eps } },
      ],
    });
    const lines = [layered, line({ lineItemId: 2, quantity: 3 })];
    const det = computeVariant(lines);
    const v = runMonteCarlo([{ key: 'v', lines }], { runs: 10, settings: ZERO_UNCERTAINTY }).variants[0];
    expect(v.a1a3.p5).toBe(det.totals['A1-A3']);
    expect(v.a1a3.p95).toBe(det.totals['A1-A3']);
  });

  it('only counts lines the deterministic calculation counts', () => {
    const lines = [line({ lineItemId: 1 }), { ...line({ lineItemId: 2, quantity: 1000 }), match: { status: 'needs_review' as const, confidence: 0.4, epd: concrete } }];
    const v = runMonteCarlo([{ key: 'v', lines }], { runs: 200 }).variants[0];
    expect(v.a1a3.deterministic).toBeCloseTo(2410, 9);
    expect(v.a1a3.p95).toBeLessThan(2410 * 1.3);
  });

  it('reports median and a P5–P95 band around the deterministic total', () => {
    const lines = [line({ lineItemId: 1, quantity: 10 })];
    const v = runMonteCarlo([{ key: 'v', lines }], { runs: 5000, settings: only({ quantity: { ...ZERO_UNCERTAINTY.quantity, excel: 0.1 } }) }).variants[0];
    expect(v.a1a3.p5).toBeLessThan(v.a1a3.median);
    expect(v.a1a3.median).toBeLessThan(v.a1a3.p95);
    expect(v.a1a3.median).toBeCloseTo(2410, -1);
    // one input with ±10 %: P5/P95 ≈ 1 ∓ 0.1·(1 − √0.1)
    expect(v.a1a3.p5 / 2410).toBeCloseTo(1 - 0.1 * (1 - Math.sqrt(0.1)), 2);
    expect(v.a1a3.p95 / 2410).toBeCloseTo(1 + 0.1 * (1 - Math.sqrt(0.1)), 2);
  });

  it('uses the quantity source for the quantity range (BIM narrower than Excel)', () => {
    const s = only({ quantity: { ...ZERO_UNCERTAINTY.quantity, ifc: 0.05, excel: 0.1 } });
    const width = (src: 'ifc' | 'excel') => {
      const v = runMonteCarlo([{ key: 'v', lines: [line({ lineItemId: 1 })], quantitySources: { lines: { 1: src } } }], { runs: 2000, settings: s }).variants[0];
      return v.a1a3.p95 - v.a1a3.p5;
    };
    expect(width('ifc')).toBeCloseTo(width('excel') / 2, 6);
  });

  it('uses the layer quantity source for layered lines', () => {
    const s = only({ quantity: { ...ZERO_UNCERTAINTY.quantity, ifc: 0.05, excel: 0.1 } });
    const layered = line({
      lineItemId: 1, unit: 'm2', quantity: 100,
      layers: [{ layerId: 11, layerIndex: 1, materialText: 'AB', quantity: 20, unit: 'm3', match: { status: 'confirmed', confidence: 1, epd: concrete } }],
    });
    const width = (src: 'ifc' | 'excel') => {
      const v = runMonteCarlo([{ key: 'v', lines: [layered], quantitySources: { lines: { 1: 'excel' }, layers: { 11: src } } }], { runs: 2000, settings: s }).variants[0];
      return v.a1a3.p95 - v.a1a3.p5;
    };
    expect(width('ifc')).toBeCloseTo(width('excel') / 2, 6);
  });

  it('uses the EPD data quality for the value range', () => {
    const s = only({ epd: { product_specific: 0.1, industry_average: 0.2, generic: 0.3 } });
    const width = (flags: string[]) => {
      const v = runMonteCarlo([{ key: 'v', lines: [line({ epd: { ...concrete, qualityFlags: flags } })] }], { runs: 2000, settings: s }).variants[0];
      return v.a1a3.p95 - v.a1a3.p5;
    };
    expect(width(['generic_dataset'])).toBeCloseTo(3 * width([]), 6);
    expect(width(['link_average'])).toBeCloseTo(2 * width([]), 6);
  });

  it('perturbs conversion factors (density) only when the conversion uses them', () => {
    const s = only({ conversion: 0.05 });
    const viaDensity = runMonteCarlo([{ key: 'v', lines: [line({ epd: timber, unit: 'm3', quantity: 10 })] }], { runs: 1000, settings: s }).variants[0];
    expect(viaDensity.a1a3.p95).toBeGreaterThan(viaDensity.a1a3.p5);
    const noDensity = runMonteCarlo([{ key: 'v', lines: [line({ epd: timber, unit: 'kg', quantity: 4700 })] }], { runs: 1000, settings: s }).variants[0];
    expect(noDensity.a1a3.p95).toBe(noDensity.a1a3.p5);
  });

  it('uses the same draws for shared inputs across variants', () => {
    // Same EPD in both variants, only the EPD value is uncertain: the smaller quantity is lower in every run.
    const s = only({ epd: { ...ZERO_UNCERTAINTY.epd, product_specific: 0.3 } });
    const mc = runMonteCarlo(
      [
        { key: 'small', lines: [line({ quantity: 9.5 })] },
        { key: 'big', lines: [line({ quantity: 10 })] },
      ],
      { runs: 2000, settings: s }
    );
    expect(mc.pairs).toEqual([{ a: 'small', b: 'big', a1a3: { aLower: 1, bLower: 0 }, aToC: { aLower: 1, bLower: 0 } }]);
  });

  it('gives each variant the same distribution whether it runs alone or with others', () => {
    const a = [line({ lineItemId: 1, quantity: 10 })];
    const b = [line({ lineItemId: 1, quantity: 300, unit: 'm3', epd: timber })];
    const alone = runMonteCarlo([{ key: 'a', lines: a }], { runs: 1000 });
    const both = runMonteCarlo([{ key: 'a', lines: a }, { key: 'b', lines: b }], { runs: 1000 });
    expect(both.variants[0]).toEqual(alone.variants[0]);
  });

  it('computes the share of runs in which one variant beats another', () => {
    const concreteVariant = [line({ lineItemId: 1, quantity: 10 })]; // 2410 kg
    const timberVariant = [line({ lineItemId: 1, quantity: 18, unit: 'm3', epd: { ...timber, qualityFlags: ['generic_dataset'] } })]; // 18 × 470 × 0.25 = 2115 kg
    const mc = runMonteCarlo([{ key: 'c', lines: concreteVariant }, { key: 't', lines: timberVariant }], { runs: 5000, settings: DEFAULT_UNCERTAINTY });
    const p = mc.pairs[0];
    expect(p.a1a3.aLower + p.a1a3.bLower).toBeLessThanOrEqual(1);
    expect(p.a1a3.bLower).toBeGreaterThan(0.6);
    expect(p.a1a3.bLower).toBeLessThan(1);
    const sentence = pairSentence(p, 'a1a3', { c: 'Concrete', t: 'Timber' }, mc.runs);
    expect(sentence.winner).toBe('t');
    expect(sentence.text).toMatch(/^Timber is lower than Concrete in \d+% of 5,000 runs$/);
  });

  it('turns a summary into non-negative error-bar offsets', () => {
    expect(rangeOffsets({ deterministic: 100, mean: 100, median: 100, p5: 90, p95: 115 }, 100)).toEqual([10, 15]);
    expect(rangeOffsets({ deterministic: 100, mean: 100, median: 100, p5: 101, p95: 99 }, 100)).toEqual([0, 0]);
  });

  it('defaults to 5,000 runs', () => {
    expect(runMonteCarlo([{ key: 'v', lines: [line({})] }]).runs).toBe(5000);
  });
});

describe('uncertainty settings', () => {
  it('has the issue defaults', () => {
    expect(quantityHalfWidth('ifc', DEFAULT_UNCERTAINTY)).toBe(0.05);
    expect(quantityHalfWidth('excel', DEFAULT_UNCERTAINTY)).toBe(0.1);
    expect(quantityHalfWidth(null, DEFAULT_UNCERTAINTY)).toBe(0.1);
    expect(DEFAULT_UNCERTAINTY.epd).toEqual({ product_specific: 0.1, industry_average: 0.2, generic: 0.3 });
    expect(DEFAULT_UNCERTAINTY.conversion).toBe(0.05);
  });

  it('classifies EPDs by their data-quality flags', () => {
    expect(epdQualityClass([])).toBe('product_specific');
    expect(epdQualityClass(undefined)).toBe('product_specific');
    expect(epdQualityClass(['expired', 'link_average'])).toBe('industry_average');
    expect(epdQualityClass(['generic_dataset'])).toBe('generic');
    expect(epdQualityClass(['representative_dataset', 'link_average'])).toBe('generic');
  });

  it('merges a partial override onto the defaults and ignores invalid input', () => {
    const s = resolveUncertainty({ quantity: { excel: 0.15 }, conversion: 0 });
    expect(s.quantity.excel).toBe(0.15);
    expect(s.quantity.ifc).toBe(0.05);
    expect(s.conversion).toBe(0);
    expect(s.epd).toEqual(DEFAULT_UNCERTAINTY.epd);
    expect(resolveUncertainty({ conversion: 2 })).toEqual(DEFAULT_UNCERTAINTY);
    expect(resolveUncertainty({ quantity: { excel: -0.1 } })).toEqual(DEFAULT_UNCERTAINTY);
    expect(resolveUncertainty('garbage')).toEqual(DEFAULT_UNCERTAINTY);
    expect(resolveUncertainty(undefined)).toEqual(DEFAULT_UNCERTAINTY);
  });

  it('reads the override cookie and falls back to the defaults', () => {
    expect(uncertaintyFromCookie(JSON.stringify({ epd: { generic: 0.4 } })).epd.generic).toBe(0.4);
    expect(uncertaintyFromCookie('{not json')).toEqual(DEFAULT_UNCERTAINTY);
    expect(uncertaintyFromCookie(undefined)).toEqual(DEFAULT_UNCERTAINTY);
  });
});
