import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { computeVariant, type EngineEpd, type EngineLine } from '@/lib/calc/engine';
import { parseIfc } from '@/lib/import/ifc';
import { parseBoq } from '@/lib/import/boq';
import {
  attributeToElements,
  elementShares,
  greyReason,
  heatValue,
  stagesOf,
  type HeatElementInput,
} from '@/lib/heatmap/attribution';
import { HEAT_RAMP, NEGATIVE_COLOR, UNMATCHED_COLOR, buildScale, rampColors } from '@/lib/heatmap/scale';
import { concreteVariantLines } from './helpers';

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

const el = (o: Partial<HeatElementInput> & { globalId: string }): HeatElementInput => ({
  ifcType: 'IfcWall',
  name: null,
  tag: null,
  lineItemId: null,
  storeyName: null,
  storeyElevation: null,
  volumeM3: null,
  areaM2: null,
  ...o,
});

/** CLT with a full GWP split: A1–A3 uptake −721, released again in C4. */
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

const concrete: EngineEpd = {
  id: 2,
  source: 'quarry',
  externalId: 'concrete:1',
  productName: 'Concrete C25/30',
  declaredUnit: 'm3',
  declaredUnitAmount: 1,
  densityKgM3: 2400,
  stages: { 'A1-A3': 241, A4: 4, C3: 3, D: -10 },
};

const line = (id: number, epd: EngineEpd | null, quantity: number, status: 'confirmed' | 'needs_review' = 'confirmed'): EngineLine => ({
  lineItemId: id,
  rowIndex: id,
  description: `row ${id}`,
  materialText: epd?.productName ?? 'unknown',
  quantity,
  unit: 'm3',
  match: epd ? { status, confidence: status === 'confirmed' ? 1 : 0.5, epd } : null,
});

/**
 * Line 1 (concrete, 10 m³) → two walls by GlobalId and reverse link (volumes 3 and 1);
 * line 2 (CLT, 2 m³) → one slab; line 3 (concrete) has no element; line 4 needs review → its wall
 * stays grey; one element is linked to nothing.
 */
function fixture(includeBiogenic = true) {
  const lines = [line(1, concrete, 10), line(2, clt, 2), line(3, concrete, 5), line(4, concrete, 1, 'needs_review')];
  const result = computeVariant(lines, { includeBiogenic });
  const lineRows = [
    { id: 1, ifcGlobalId: 'w1' },
    { id: 2, ifcGlobalId: 's1' },
    { id: 3, ifcGlobalId: null },
    { id: 4, ifcGlobalId: 'w3' },
  ];
  const elements = [
    el({ globalId: 'w1', volumeM3: 3 }),
    el({ globalId: 'w2', volumeM3: 1, lineItemId: 1 }),
    el({ globalId: 's1', ifcType: 'IfcSlab', volumeM3: 2 }),
    el({ globalId: 'w3', volumeM3: 0.5 }),
    el({ globalId: 'x1', ifcType: 'IfcWindow' }),
  ];
  return { result, att: attributeToElements(result.lines, lineRows, elements) };
}

const byId = (a: ReturnType<typeof attributeToElements>) => new Map(a.elements.map((e) => [e.globalId, e]));

describe('attributeToElements', () => {
  it('elements sum to the variant total of the attributed lines; unlinked lines are "not in model"', () => {
    const { result, att } = fixture();
    const elA1a3 = sum(att.elements.map((e) => e.a1a3 ?? 0));
    const elAc = sum(att.elements.map((e) => e.ac ?? 0));
    expect(att.attributed.lines).toBe(2);
    expect(att.notInModel.lines).toBe(1);
    expect(elA1a3).toBeCloseTo(att.attributed.a1a3, 9);
    expect(elAc).toBeCloseTo(att.attributed.ac, 9);
    expect(att.attributed.a1a3 + att.notInModel.a1a3).toBeCloseTo(result.totals['A1-A3'], 9);
    expect(att.attributed.ac + att.notInModel.ac).toBeCloseTo(result.totals['A-C_declared'], 9);
  });

  it('splits a line over its elements by volume, and the parts add back to the line exactly', () => {
    const { result, att } = fixture();
    const m = byId(att);
    const l1 = result.lines.find((l) => l.lineItemId === 1)!;
    expect(m.get('w1')!.a1a3).toBeCloseTo(l1.a1a3! * 0.75, 9);
    expect(m.get('w2')!.a1a3).toBeCloseTo(l1.a1a3! * 0.25, 9);
    expect(m.get('w1')!.a1a3! + m.get('w2')!.a1a3!).toBe(l1.a1a3);
    const e = m.get('w1')!.entries[0];
    expect(e.basis).toBe('volume');
    expect(e.share).toBe(0.75);
    expect(e.quantity).toBe(7.5);
    expect(e.elementsOnLine).toBe(2);
    expect(e.epd?.productName).toBe('Concrete C25/30');
    expect(e.factor).toBe(1);
  });

  it('module D never enters A–C', () => {
    const { att } = fixture();
    const w1 = byId(att).get('w1')!;
    expect(w1.ac).toBeCloseTo(0.75 * 10 * (241 + 4 + 3), 9);
    expect(w1.entries[0].stages.find((s) => s.stage === 'D')!.kgCo2e).toBeCloseTo(0.75 * 10 * -10, 9);
  });

  it('elements with no counted line are null (grey) but keep the ledger entry with the reason', () => {
    const { att } = fixture();
    const m = byId(att);
    expect(m.get('x1')!.a1a3).toBeNull();
    expect(m.get('x1')!.entries).toEqual([]);
    const w3 = m.get('w3')!;
    expect(w3.a1a3).toBeNull();
    expect(w3.entries).toHaveLength(1);
    expect(w3.entries[0].included).toBe(false);
    expect(w3.entries[0].exclusionReason).toMatch(/needs review/);
    expect(greyReason(w3, 'a1a3', 'total')).toMatch(/no counted line/);
    expect(greyReason(m.get('x1')!, 'a1a3', 'total')).toMatch(/not linked/);
  });

  it('elementShares falls back from volume to area to count', () => {
    expect(elementShares([{ volumeM3: 1, areaM2: null }, { volumeM3: 3, areaM2: null }])).toEqual({ basis: 'volume', shares: [0.25, 0.75] });
    expect(elementShares([{ volumeM3: 1, areaM2: 2 }, { volumeM3: null, areaM2: 2 }])).toEqual({ basis: 'area', shares: [0.5, 0.5] });
    expect(elementShares([{ volumeM3: null, areaM2: null }, { volumeM3: 2, areaM2: null }]).basis).toBe('count');
    expect(elementShares([])).toEqual({ basis: null, shares: [] });
  });
});

describe('stage selection and per m³', () => {
  it('A1–A3 vs A–C', () => {
    const { att } = fixture();
    const w1 = byId(att).get('w1')!;
    expect(heatValue(w1, 'a1a3', 'total')).toBe(w1.a1a3);
    expect(heatValue(w1, 'ac', 'total')).toBe(w1.ac);
    expect(w1.ac!).toBeGreaterThan(w1.a1a3!);
    expect(stagesOf('a1a3')).toEqual(['A1-A3']);
    expect(stagesOf('ac')).not.toContain('D');
    expect(stagesOf('ac')).toContain('C4');
  });

  it('per m³ divides by the element volume; no volume → grey', () => {
    const { att } = fixture();
    const w1 = byId(att).get('w1')!;
    // 7.5 m³ of concrete at 241 kg/m³ placed in a 3 m³ element
    expect(heatValue(w1, 'a1a3', 'perM3')).toBeCloseTo((7.5 * 241) / 3, 9);
    const noVol = { a1a3: 100, ac: 120, volumeM3: null, entries: w1.entries };
    expect(heatValue(noVol, 'a1a3', 'perM3')).toBeNull();
    expect(heatValue(noVol, 'a1a3', 'total')).toBe(100);
    expect(greyReason(noVol, 'a1a3', 'perM3')).toMatch(/no volume/);
    expect(heatValue({ a1a3: 5, ac: 5, volumeM3: 0 }, 'ac', 'perM3')).toBeNull();
  });
});

describe('biogenic toggle', () => {
  it('on: timber A1–A3 is negative (uptake), off: fossil + luluc only', () => {
    const on = byId(fixture(true).att).get('s1')!;
    const off = byId(fixture(false).att).get('s1')!;
    expect(on.a1a3).toBe(-1200);
    expect(off.a1a3).toBe(242);
    // the uptake is released again in C4, so A–C nets out the same either way
    expect(on.ac).toBeCloseTo(2 * (-600 + 10 + 5 + 723), 9);
    expect(off.ac).toBeCloseTo(2 * (121 + 10 + 5 + 2), 9);
    expect(on.entries[0].biogenicNote).toBeNull();
  });

  it('lines without a split are unchanged by the toggle', () => {
    const on = byId(fixture(true).att).get('w1')!;
    const off = byId(fixture(false).att).get('w1')!;
    expect(off.a1a3).toBe(on.a1a3);
    expect(on.entries[0].biogenicNote).toMatch(/biogenic data not available/);
  });

  it('sums still match the variant total with biogenic carbon excluded', () => {
    const { result, att } = fixture(false);
    expect(sum(att.elements.map((e) => e.a1a3 ?? 0)) + att.notInModel.a1a3).toBeCloseTo(result.totals['A1-A3'], 9);
  });
});

describe('real hackathon model (concrete variant)', () => {
  it('every counted line with an element is attributed and the elements add up', async () => {
    const parsed = await parseIfc(readFileSync('data/hackathon/Stavba_M_A_beton.ifc'));
    const boq = await parseBoq(readFileSync('data/hackathon/popis_Stavba_M_A_beton.xlsx'));
    const lines = await concreteVariantLines();
    const result = computeVariant(lines);
    const lineRows = boq.items.map((it, i) => ({ id: i + 1, ifcGlobalId: it.ifcGlobalId }));
    const elements = parsed.elements.map((e) => ({ ...e, lineItemId: null }));
    const att = attributeToElements(result.lines, lineRows, elements);
    expect(att.attributed.lines).toBeGreaterThan(0);
    expect(att.attributed.lines + att.notInModel.lines).toBe(result.coverage.linesIncluded);
    const elSum = sum(att.elements.map((e) => e.a1a3 ?? 0));
    expect(Math.abs(elSum - att.attributed.a1a3)).toBeLessThan(1e-6 * Math.abs(att.attributed.a1a3));
    expect(att.attributed.a1a3 + att.notInModel.a1a3).toBeCloseTo(result.totals['A1-A3'], 6);
    expect(att.elements.some((e) => e.a1a3 === null)).toBe(true);
  });
});

describe('colour scale and legend bins', () => {
  it('quantile bins: each bin holds about the same number of elements, ranges are actual min–max', () => {
    const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const s = buildScale(values, 5);
    expect(s.bins.map((b) => [b.min, b.max, b.count])).toEqual([[1, 2, 2], [3, 4, 2], [5, 6, 2], [7, 8, 2], [9, 10, 2]]);
    expect(s.bins.map((b) => b.color)).toEqual([...HEAT_RAMP]);
    expect(s.colorFor(1)).toBe(HEAT_RAMP[0]);
    expect(s.colorFor(10)).toBe(HEAT_RAMP[4]);
    expect(s.colorFor(6.5)).toBe(HEAT_RAMP[3]);
    expect(s.colorFor(1000)).toBe(HEAT_RAMP[4]);
  });

  it('a skewed distribution still spreads small elements over several colours', () => {
    const s = buildScale([1, 1.2, 1.4, 1.6, 2, 2.5, 3, 4, 5, 10000], 5);
    expect(new Set([1, 1.6, 3, 5].map(s.colorFor)).size).toBeGreaterThan(2);
    expect(s.colorFor(10000)).toBe(HEAT_RAMP[4]);
  });

  it('every non-negative value falls in exactly one bin and counts add up', () => {
    const values = [0, 0, 0, 5, 5, 5, 5, 9, 12, null, null, -3];
    const s = buildScale(values);
    expect(sum(s.bins.map((b) => b.count))).toBe(9);
    for (let i = 1; i < s.bins.length; i++) expect(s.bins[i].min).toBeGreaterThan(s.bins[i - 1].max);
    expect(s.unmatched).toEqual({ color: UNMATCHED_COLOR, count: 2 });
    expect(s.negative).toEqual({ min: -3, max: -3, color: NEGATIVE_COLOR, count: 1 });
  });

  it('grey for null, own colour below zero', () => {
    const s = buildScale([1, 2, 3]);
    expect(s.colorFor(null)).toBe(UNMATCHED_COLOR);
    expect(s.colorFor(-0.5)).toBe(NEGATIVE_COLOR);
    expect(s.negative).toBeNull();
  });

  it('equal values collapse into one bin; no values → no bins', () => {
    const s = buildScale([7, 7, 7, 7]);
    expect(s.bins).toEqual([{ min: 7, max: 7, color: rampColors(1)[0], count: 4 }]);
    const empty = buildScale([null, null]);
    expect(empty.bins).toEqual([]);
    expect(empty.colorFor(3)).toBe(UNMATCHED_COLOR);
  });

  it('fewer values than bins → one bin per value, light to dark', () => {
    const s = buildScale([10, 20], 5);
    expect(s.bins.map((b) => b.color)).toEqual([HEAT_RAMP[0], HEAT_RAMP[4]]);
  });
});
