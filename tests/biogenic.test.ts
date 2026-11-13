import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BIOGENIC_NOT_AVAILABLE,
  computeLine,
  computeVariant,
  gwpSplitStatus,
  type EngineEpd,
  type EngineLine,
} from '@/lib/calc/engine';
import { resultsToStore } from '@/lib/calc/ledger';
import { buildReceiptPayload } from '@/lib/receipt/receipt';
import { normalizeQuarryProduct } from '@/lib/quarry/normalize';
import { parseIncludeBiogenic } from '@/lib/prefs';

/**
 * Cross-laminated timber per m³. The biogenic carbon taken up in A1-A3 (−721) is released again
 * at end of life (C4 +721); the EPD declares the split for every stage.
 */
const clt: EngineEpd = {
  id: 1,
  source: 'quarry',
  externalId: 'clt:1',
  productName: 'CLT panel',
  declaredUnit: 'm3',
  declaredUnitAmount: 1,
  densityKgM3: 470,
  stages: { 'A1-A3': -600, A4: 10, C3: 5, C4: 723, D: -50 },
  split: {
    'A1-A3': { fossil: 120, biogenic: -721, luluc: 1 },
    A4: { fossil: 10, biogenic: 0, luluc: 0 },
    C3: { fossil: 5, biogenic: 0, luluc: 0 },
    C4: { fossil: 2, biogenic: 721, luluc: 0 },
    D: { fossil: -50, biogenic: 0, luluc: 0 },
  },
};

/** Concrete with no GWP split (EN 15804+A1). */
const concrete: EngineEpd = {
  id: 2,
  source: 'quarry',
  externalId: 'concrete:1',
  productName: 'Concrete C25/30',
  declaredUnit: 'm3',
  declaredUnitAmount: 1,
  densityKgM3: 2400,
  stages: { 'A1-A3': 241, C3: 3 },
  qualityFlags: ['en15804_a1'],
};

const line = (epd: EngineEpd, quantity: number, id = 1): EngineLine => ({
  lineItemId: id,
  rowIndex: id,
  description: `row ${id}`,
  materialText: epd.productName,
  quantity,
  unit: 'm3',
  match: { status: 'confirmed', confidence: 1, epd },
});

const stageKg = (r: ReturnType<typeof computeLine>, stage: string) => r.stages.find((s) => s.stage === stage)!.kgCo2e;

describe('biogenic toggle on a timber line', () => {
  it('on = GWP-total, off = GWP-fossil + GWP-luluc, per stage', () => {
    const on = computeLine(line(clt, 2), { includeBiogenic: true });
    const off = computeLine(line(clt, 2), { includeBiogenic: false });
    expect(on.biogenicData).toBe('split');
    expect(on.biogenicNote).toBeNull();
    expect(stageKg(on, 'A1-A3')).toBe(-1200);
    expect(stageKg(off, 'A1-A3')).toBe(242);
    expect(stageKg(on, 'C4')).toBe(1446);
    expect(stageKg(off, 'C4')).toBe(4);
    expect(on.a1a3).toBe(-1200);
    expect(off.a1a3).toBe(242);
    // the biogenic part is reported either way
    expect(on.stages.find((s) => s.stage === 'A1-A3')!.biogenicKgCo2e).toBe(-1442);
    expect(off.stages.find((s) => s.stage === 'A1-A3')!.biogenicKgCo2e).toBe(-1442);
  });

  it('default is biogenic included (GWP-total), identical to the result before the toggle', () => {
    expect(computeLine(line(clt, 2))).toEqual(computeLine(line(clt, 2), { includeBiogenic: true }));
    const noSplit = { ...clt, split: undefined };
    const r = computeLine(line(clt, 2));
    const before = computeLine(line(noSplit, 2));
    expect(r.stages.map((s) => [s.stage, s.kgCo2e])).toEqual(before.stages.map((s) => [s.stage, s.kgCo2e]));
  });

  it('totals with and without biogenic carbon', () => {
    const on = computeVariant([line(clt, 2)], { includeBiogenic: true });
    const off = computeVariant([line(clt, 2)], { includeBiogenic: false });
    expect(on.biogenic.included).toBe(true);
    expect(off.biogenic.included).toBe(false);
    expect(on.totals['A1-A3']).toBe(-1200);
    expect(off.totals['A1-A3']).toBe(242);
    // whole life: 2 × (−600 + 10 + 5 + 723) vs 2 × (121 + 10 + 5 + 2)
    expect(on.totals['A-C_declared']).toBeCloseTo(276, 9);
    expect(off.totals['A-C_declared']).toBeCloseTo(276, 9);
    // D is reported separately and never added, either way
    expect(on.totals.D).toBe(-100);
    expect(off.totals.D).toBe(-100);
    expect(on.byStageGroup.d).toBe(-100);
  });

  it('A1–A3 uptake and C3/C4 release cancel out where the EPD declares both', () => {
    const v = computeVariant([line(clt, 2)]);
    expect(v.biogenic.uptakeA1A3).toBe(-1442);
    expect(v.biogenic.releaseC3C4).toBe(1442);
    expect(v.biogenic.uptakeA1A3 + v.biogenic.releaseC3C4).toBe(0);
    // so whole-life A–C is the same with and without biogenic carbon
    const off = computeVariant([line(clt, 2)], { includeBiogenic: false });
    expect(v.totals['A-C_declared']).toBeCloseTo(off.totals['A-C_declared'], 9);
    // while A1-A3 alone flatters timber when biogenic carbon is included
    expect(v.totals['A1-A3']).toBeLessThan(off.totals['A1-A3']);
  });

  it('a timber EPD that declares only the uptake does not cancel (A–C differs by the uptake)', () => {
    const noEol: EngineEpd = { ...clt, stages: { 'A1-A3': -600 }, split: { 'A1-A3': clt.split!['A1-A3'] } };
    const on = computeVariant([line(noEol, 1)]);
    const off = computeVariant([line(noEol, 1)], { includeBiogenic: false });
    expect(on.biogenic.releaseC3C4).toBe(0);
    expect(on.totals['A-C_declared'] - off.totals['A-C_declared']).toBe(-721);
  });
});

describe('lines without a GWP split', () => {
  it('are labelled "biogenic data not available" and use GWP-total either way', () => {
    const on = computeLine(line(concrete, 1), { includeBiogenic: true });
    const off = computeLine(line(concrete, 1), { includeBiogenic: false });
    expect(on.biogenicData).toBe('not_available');
    expect(on.biogenicNote).toMatch(new RegExp(`^${BIOGENIC_NOT_AVAILABLE}`));
    expect(off.stages).toEqual(on.stages);
    expect(off.a1a3).toBe(241);
    expect(on.stages.every((s) => s.biogenicKgCo2e === null)).toBe(true);
  });

  it('a split missing on one declared stage makes the whole line "not available" (no mixing)', () => {
    const partial: EngineEpd = { ...clt, split: { ...clt.split, C4: { fossil: null, biogenic: 721, luluc: null } } };
    const status = gwpSplitStatus(partial);
    expect(status).toEqual({ usable: false, note: expect.stringContaining('no GWP split for C4') });
    const off = computeLine(line(partial, 1), { includeBiogenic: false });
    expect(off.a1a3).toBe(-600);
    expect(off.biogenicData).toBe('not_available');
  });

  it('an EPD flagged gwp_split_inconsistent is not split', () => {
    const bad: EngineEpd = { ...clt, qualityFlags: ['gwp_split_inconsistent'] };
    const off = computeLine(line(bad, 1), { includeBiogenic: false });
    expect(off.a1a3).toBe(-600);
    expect(off.biogenicNote).toMatch(/inconsistent/);
  });

  it('mixed variant: only split lines change, and the count of lines without split is reported', () => {
    const lines = [line(clt, 2, 1), line(concrete, 1, 2)];
    const on = computeVariant(lines);
    const off = computeVariant(lines, { includeBiogenic: false });
    expect(on.totals['A1-A3']).toBe(-1200 + 241);
    expect(off.totals['A1-A3']).toBe(242 + 241);
    expect(on.biogenic.linesWithoutSplit).toBe(1);
    expect(on.biogenic.byStage['A1-A3']).toBe(-1442);
  });
});

describe('what the toggle never changes', () => {
  it('which lines are counted: the plausibility guard checks GWP-total', () => {
    // 1 kg of material: GWP-total A1-A3 is 30 kg/kg (implausible), fossil + luluc only 5
    const odd: EngineEpd = {
      ...clt,
      declaredUnit: 'kg',
      stages: { 'A1-A3': 30 },
      split: { 'A1-A3': { fossil: 5, biogenic: 25, luluc: 0 } },
    };
    const l: EngineLine = { ...line(odd, 1), unit: 'kg' };
    expect(computeLine(l, { includeBiogenic: true }).included).toBe(false);
    expect(computeLine(l, { includeBiogenic: false }).included).toBe(false);
  });

  it('stored results and receipts are GWP-total only', () => {
    const off = computeVariant([line(clt, 2)], { includeBiogenic: false });
    expect(() => resultsToStore({ variantId: 1, modelVersionId: 1 }, off, () => null)).toThrow(/GWP-total/);
    expect(() =>
      buildReceiptPayload(off, {
        generatedAt: '2026-11-13T00:00:00Z',
        signed: false,
        project: { name: 'p', gfaM2: null },
        variant: { name: 'v', boqFilename: null, ifcFilename: null },
        lineExtras: new Map(),
      })
    ).toThrow(/GWP-total/);
    const on = computeVariant([line(clt, 2)]);
    expect(resultsToStore({ variantId: 1, modelVersionId: 1 }, on, () => null).find((r) => r.stage === 'A1-A3')!.kgCo2e).toBe(-1200);
  });

  it('free plan (A1-A3 only) still applies the split to A1-A3', () => {
    // what limitStages (lib/variants/calc.ts) does: keep only A1-A3 in `stages`, split untouched
    const limited = line({ ...clt, stages: { 'A1-A3': clt.stages['A1-A3'] } }, 2);
    const off = computeVariant([limited], { includeBiogenic: false });
    expect(off.totals['A1-A3']).toBe(242);
    expect(off.lines[0].biogenicData).toBe('split');
  });
});

describe('layered lines', () => {
  const layered = (layerEpds: EngineEpd[]): EngineLine => ({
    ...line(clt, 1),
    layers: layerEpds.map((epd, i) => ({
      layerId: i + 1,
      layerIndex: i + 1,
      materialText: epd.productName,
      quantity: 1,
      unit: 'm3',
      match: { status: 'confirmed', confidence: 1, epd },
    })),
  });

  it('sums the per-layer values with the toggle applied to each layer', () => {
    const off = computeLine(layered([clt, clt]), { includeBiogenic: false });
    expect(off.a1a3).toBe(242);
    expect(off.biogenicData).toBe('split');
    expect(off.stages.find((s) => s.stage === 'A1-A3')!.biogenicKgCo2e).toBe(-1442);
  });

  it('is "partial" when only some layers have a split', () => {
    const r = computeLine(layered([clt, concrete]), { includeBiogenic: false });
    expect(r.biogenicData).toBe('partial');
    expect(r.biogenicNote).toMatch(/layer 2/);
    expect(r.a1a3).toBe(121 + 241);
  });
});

describe('real fixture: EPS (Quarry 298) declares the split', () => {
  it('on equals GWP-total; off removes the biogenic part', () => {
    const raw = JSON.parse(JSON.parse(readFileSync('data/fixtures/quarry/get_product_298.json', 'utf8')).content[0].text);
    const n = normalizeQuarryProduct(raw)!;
    const epd: EngineEpd = { ...n.epd, stages: n.stages, split: n.split };
    const l: EngineLine = { ...line(epd, 1), unit: epd.declaredUnit as EngineLine['unit'] };
    const on = computeLine(l);
    const off = computeLine(l, { includeBiogenic: false });
    expect(on.biogenicData).toBe('split');
    const a1a3 = n.split['A1-A3']!;
    expect(off.stages.find((s) => s.stage === 'A1-A3')!.gwpPerDeclaredUnit).toBe(a1a3.fossil! + a1a3.luluc!);
    expect(on.stages.find((s) => s.stage === 'A1-A3')!.gwpPerDeclaredUnit).toBe(n.stages['A1-A3']);
  });
});

describe('toggle cookie', () => {
  it('defaults to on; only "0" turns it off', () => {
    expect(parseIncludeBiogenic(undefined)).toBe(true);
    expect(parseIncludeBiogenic('1')).toBe(true);
    expect(parseIncludeBiogenic('junk')).toBe(true);
    expect(parseIncludeBiogenic('0')).toBe(false);
  });
});
