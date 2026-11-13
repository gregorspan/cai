import { describe, expect, it } from 'vitest';
import { computeLine, computeVariant, type EngineEpd, type EngineLine } from '@/lib/calc/engine';

const concrete: EngineEpd = {
  source: 'quarry', externalId: '2432:2935', productName: 'Beton C25/30',
  declaredUnit: 'm3', declaredUnitAmount: 1, densityKgM3: null,
  stages: { 'A1-A3': 241, C1: 26.1, C2: 15.3, C3: 3.61, C4: 0.118, D: -9.33 },
};
const rebar: EngineEpd = {
  source: 'quarry', externalId: '1327:1617', productName: 'Betonstahl',
  declaredUnit: 't', declaredUnitAmount: 1, densityKgM3: null,
  stages: { 'A1-A3': 613, C3: 22.1, D: -58 },
};
const screedPer1000kg: EngineEpd = {
  source: 'quarry', externalId: '6421:x', productName: 'Screed',
  declaredUnit: 'kg', declaredUnitAmount: 1000, densityKgM3: null,
  stages: { 'A1-A3': 124.177598267268 },
};

const line = (over: Partial<EngineLine> & { epd?: EngineEpd | null; status?: EngineLine['match'] extends infer M ? M extends { status: infer S } ? S : never : never }): EngineLine => ({
  lineItemId: over.lineItemId ?? 1,
  rowIndex: over.rowIndex ?? 1,
  description: 'x',
  materialText: over.materialText ?? 'Armirani beton C25/30',
  elementType: over.elementType ?? 'IfcWall',
  quantity: over.quantity ?? 10,
  unit: over.unit ?? 'm3',
  thicknessM: over.thicknessM ?? null,
  densityKgM3: over.densityKgM3 ?? null,
  match: over.epd === null ? null : { status: over.status ?? 'confirmed', confidence: 0.9, epd: over.epd ?? concrete },
});

describe('computeLine', () => {
  it('same unit: kg = quantity × gwp / declared amount', () => {
    const r = computeLine(line({ quantity: 10 }));
    expect(r.included).toBe(true);
    expect(r.a1a3).toBe(2410);
    expect(r.stages.find((s) => s.stage === 'C2')!.kgCo2e).toBeCloseTo(153, 10);
  });
  it('m3 → t with density from the bill of quantities', () => {
    const r = computeLine(line({ quantity: 0.06135, densityKgM3: 7850, epd: rebar }));
    expect(r.conversion.factor).toBe(7.85);
    expect(r.a1a3).toBeCloseTo(0.06135 * 7.85 * 613, 10);
    expect(r.conversion.note).toMatch(/bill of quantities/);
  });
  it('declared unit amount ≠ 1 divides', () => {
    const r = computeLine(line({ quantity: 9.6, densityKgM3: 2000, epd: screedPer1000kg }));
    expect(r.a1a3).toBeCloseTo((9.6 * 2000 * 124.177598267268) / 1000, 9);
  });
  it('falls back to EPD density', () => {
    const r = computeLine(line({ quantity: 2, epd: { ...rebar, densityKgM3: 7800 } }));
    expect(r.conversion.factor).toBe(7.8);
    expect(r.conversion.note).toMatch(/from EPD/);
  });
  it('missing density → excluded, needs_review, note says density', () => {
    const r = computeLine(line({ quantity: 2, epd: rebar }));
    expect(r.included).toBe(false);
    expect(r.effectiveStatus).toBe('needs_review');
    expect(r.exclusionReason).toMatch(/density/);
  });
  it('missing thickness → excluded with thickness note', () => {
    const r = computeLine(line({ unit: 'm2', quantity: 1.47, epd: { ...concrete, declaredUnit: 'kg' }, densityKgM3: 2500 }));
    expect(r.included).toBe(false);
    expect(r.exclusionReason).toMatch(/thickness/);
  });
  it('D is computed but never part of A–C', () => {
    const r = computeLine(line({ quantity: 1 }));
    expect(r.d).toBeCloseTo(-9.33, 12);
    expect(r.aToC).toBeCloseTo(241 + 26.1 + 15.3 + 3.61 + 0.118, 10);
  });
  it('undeclared stages are absent, not zero', () => {
    const r = computeLine(line({ quantity: 1, densityKgM3: 7850, epd: rebar }));
    expect(r.declaredStages).toEqual(['A1-A3', 'C3', 'D']);
    expect(r.stages.find((s) => s.stage === 'A4')).toBeUndefined();
  });
  it('needs_review / rejected / no_match lines are excluded with reasons', () => {
    expect(computeLine(line({ status: 'needs_review' })).exclusionReason).toMatch(/review/);
    expect(computeLine(line({ status: 'rejected' })).exclusionReason).toMatch(/rejected/);
    expect(computeLine(line({ epd: null })).exclusionReason).toMatch(/not matched/);
  });
  it('keeps full precision (no rounding)', () => {
    const r = computeLine(line({ quantity: 0.1 + 0.2 }));
    expect(r.a1a3).toBe((0.1 + 0.2) * 1 * 241 / 1);
  });
});

describe('computeVariant', () => {
  const lines = [
    line({ lineItemId: 1, rowIndex: 1, quantity: 10 }),
    line({ lineItemId: 2, rowIndex: 2, quantity: 0.5, densityKgM3: 7850, epd: rebar, materialText: 'Armaturno jeklo B500B' }),
    line({ lineItemId: 3, rowIndex: 3, quantity: 3, epd: null, materialText: 'Prodec' }),
  ];
  const v = computeVariant(lines, { gfaM2: 320 });

  it('sums included lines; D separate', () => {
    const a1a3 = 10 * 241 + 0.5 * 7.85 * 613;
    expect(v.totals['A1-A3']).toBeCloseTo(a1a3, 9);
    expect(v.totals.D).toBeCloseTo(10 * -9.33 + 0.5 * 7.85 * -58, 9);
    const aToC = a1a3 + 10 * (26.1 + 15.3 + 3.61 + 0.118) + 0.5 * 7.85 * 22.1;
    expect(v.totals['A-C_declared']).toBeCloseTo(aToC, 9);
    expect(v.totals.perM2A1A3).toBeCloseTo(a1a3 / 320, 12);
  });
  it('lists excluded lines with reasons', () => {
    expect(v.excluded).toHaveLength(1);
    expect(v.excluded[0]).toMatchObject({ rowIndex: 3, materialText: 'Prodec' });
  });
  it('reports stage coverage', () => {
    expect(v.coverage.linesIncluded).toBe(2);
    expect(v.coverage.fullyDeclared).toEqual(['A1-A3', 'C3', 'D']);
    expect(v.coverage.partiallyDeclared).toEqual(['C1', 'C2', 'C4']);
  });
  it('is deterministic regardless of input order', () => {
    const w = computeVariant([...lines].reverse(), { gfaM2: 320 });
    expect(w.totals).toEqual(v.totals);
  });
  it('per m² is null without GFA', () => {
    expect(computeVariant(lines).totals.perM2A1A3).toBeNull();
  });
});

describe('plausibility guard', () => {
  const brickPerKgWrong: EngineEpd = { source: 'quarry', externalId: '4487:3081', productName: 'POROTON', declaredUnit: 'kg', declaredUnitAmount: 1, densityKgM3: null, stages: { 'A1-A3': 79.34 } };
  it('excludes a line whose A1-A3 exceeds 25 kg CO2e per kg of material', () => {
    const r = computeLine(line({ quantity: 4.2857, densityKgM3: 800, epd: brickPerKgWrong, materialText: 'Opečni modularni blok' }));
    expect(r.included).toBe(false);
    expect(r.effectiveStatus).toBe('needs_review');
    expect(r.exclusionReason).toMatch(/implausible: A1-A3 = 79\.3 kg CO₂e per kg/);
  });
  it('accepts negative biogenic values within range (timber)', () => {
    const clt: EngineEpd = { ...brickPerKgWrong, declaredUnit: 'm3', stages: { 'A1-A3': -664 } };
    const r = computeLine(line({ quantity: 2.5, densityKgM3: 470, epd: clt }));
    expect(r.included).toBe(true);
    expect(r.a1a3).toBeCloseTo(-1660, 9);
  });
  it('excludes lines whose EPD is flagged gwp_implausible', () => {
    const r = computeLine(line({ quantity: 1, epd: { ...concrete, qualityFlags: ['gwp_implausible'] } }));
    expect(r.included).toBe(false);
  });
});
