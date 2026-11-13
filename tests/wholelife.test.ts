import { describe, expect, it } from 'vitest';
import {
  compareWholeLife,
  componentsFromResult,
  computeWholeLife,
  findCrossings,
  operationalAnnual,
  replacementYears,
  serviceLifeCategory,
  type Component,
  type WholeLifeInput,
} from '@/lib/calc/wholelife';
import { computeVariant, type EngineEpd, type EngineLine } from '@/lib/calc/engine';
import { comparisonFacts, explainComparison, unsupportedNumbers } from '@/lib/wholelife/explain';

const comp = (label: string, initialKg: number, serviceLifeYears: number | null, endOfLifeKg: number | null = null): Component => ({
  key: label,
  label,
  categoryKey: label,
  categoryLabel: label,
  serviceLifeYears,
  serviceLifeSource: 'test',
  initialKg,
  endOfLifeKg,
  lines: 1,
});

/** A variant whose operational carbon is exactly `annualKg` (electricity with a user factor of 1 kg/kWh). */
const variant = (id: number, name: string, components: Component[], annualKg: number | null): WholeLifeInput => ({
  id,
  name,
  components,
  moduleDKg: 0,
  declaredStages: ['A1-A3'],
  excludedLines: 0,
  linesTotal: components.length,
  energy: annualKg === null ? [] : [{ endUse: 'heating', carrier: 'electricity', kwhPerYear: annualKg, factorKgPerKwh: 1 }],
});

describe('cumulative curve', () => {
  it('adds initial embodied in year 0 and constant operational carbon every year (issue example)', () => {
    const a = computeWholeLife(variant(1, 'House A', [comp('structure', 20_000, null)], 2_400), 50);
    expect(a.points).toHaveLength(51);
    expect(a.points[0].total).toBe(20_000);
    expect(a.points[1].total).toBe(22_400);
    expect(a.points[10].total).toBe(44_000);
    expect(a.totalKg).toBe(140_000);
    const b = computeWholeLife(variant(2, 'House B', [comp('structure', 32_000, null)], 1_200), 50);
    expect(b.totalKg).toBe(92_000);
  });

  it('cumulative points are the running sum of their parts and never decrease', () => {
    const r = computeWholeLife(variant(1, 'V', [comp('structure', 10_000, null), comp('window', 3_000, 25, 200)], 500), 60);
    for (const p of r.points) expect(p.total).toBeCloseTo(p.embodied + p.operational + p.replacement + p.endOfLife, 9);
    for (let y = 1; y < r.points.length; y++) expect(r.points[y].total).toBeGreaterThanOrEqual(r.points[y - 1].total);
  });
});

describe('replacements', () => {
  it('replaces at multiples of the service life before the end of the period', () => {
    expect(replacementYears(25, 50)).toEqual([25]);
    expect(replacementYears(25, 60)).toEqual([25, 50]);
    expect(replacementYears(30, 20)).toEqual([]);
    expect(replacementYears(10, 30)).toEqual([10, 20]);
    expect(replacementYears(null, 60)).toEqual([]);
  });

  it('adds the replacement (A1–A5 + disposal C1–C4) in the replacement year only', () => {
    const r = computeWholeLife(variant(1, 'V', [comp('structure', 10_000, null), comp('window', 3_000, 25, 200)], null), 50);
    expect(r.events.filter((e) => e.kind === 'replacement').map((e) => [e.year, e.kg])).toEqual([[25, 3_200]]);
    expect(r.points[24].total).toBe(13_000);
    expect(r.points[25].total).toBe(16_200);
    expect(r.points[26].total).toBe(16_200);
    // End of life of the original components (C1–C4) in the last year.
    expect(r.events.find((e) => e.kind === 'end_of_life')).toMatchObject({ year: 50, kg: 200 });
    expect(r.points[49].total).toBe(16_200);
    expect(r.points[50].total).toBe(16_400);
    expect(r.replacementKg).toBe(3_200);
  });

  it('takes components and service lives from the existing engine result', () => {
    const epd = (stages: EngineEpd['stages']): EngineEpd => ({
      source: 'test', externalId: 'x', productName: 'x', declaredUnit: 'kg', declaredUnitAmount: 1, densityKgM3: null, stages,
    });
    const line = (id: number, materialText: string, elementType: string, stages: EngineEpd['stages']): EngineLine => ({
      lineItemId: id, rowIndex: id, description: materialText, materialText, elementType, quantity: 100, unit: 'kg',
      match: { status: 'confirmed', confidence: 1, epd: epd(stages) },
    });
    const result = computeVariant([
      line(1, 'Armirani beton C25/30', 'IfcWall', { 'A1-A3': 0.1, C3: 0.01 }),
      line(2, 'PVC okenski okvir', 'IfcWindow', { 'A1-A3': 2, A4: 0.1, C4: 0.5, D: -1 }),
      line(3, 'Silikatni zaključni omet', 'IfcWall', { 'A1-A3': 0.5 }),
    ]);
    const comps = componentsFromResult(result);
    const win = comps.find((c) => c.label === 'PVC okenski okvir')!;
    expect(win).toMatchObject({ categoryKey: 'windows_doors', serviceLifeYears: 30 });
    expect(win.initialKg).toBeCloseTo(210, 9); // A1-A3 + A4, D not added
    expect(win.endOfLifeKg).toBeCloseTo(50, 9);
    expect(comps.find((c) => c.label.startsWith('Armirani'))!.serviceLifeYears).toBeNull();
    expect(comps.find((c) => c.label.startsWith('Silikatni'))!.endOfLifeKg).toBeNull();
    // Overrides replace the default for the whole category.
    expect(componentsFromResult(result, { windows_doors: 20 }).find((c) => c.label === 'PVC okenski okvir')!.serviceLifeYears).toBe(20);
  });

  it('categorises the hackathon materials', () => {
    expect(serviceLifeCategory({ materialText: 'Troslojno izolacijsko steklo', elementType: 'IfcWindow' }).years).toBe(30);
    expect(serviceLifeCategory({ materialText: 'Les (vrata)', elementType: 'IfcDoor' }).key).toBe('windows_doors');
    expect(serviceLifeCategory({ materialText: 'Bitumenska hidroizolacija', elementType: 'IfcSlab' }).key).toBe('roof_covering');
    expect(serviceLifeCategory({ materialText: 'Lesena fasadna obloga (macesen)', elementType: 'IfcWall' }).key).toBe('cladding');
    expect(serviceLifeCategory({ materialText: 'Mavčno-kartonska plošča', elementType: 'IfcWall' }).key).toBe('dry_lining');
    expect(serviceLifeCategory({ materialText: 'Apneno-cementni omet', elementType: 'IfcWall' }).key).toBe('render');
    expect(serviceLifeCategory({ materialText: 'Cementni estrih', elementType: 'IfcSlab' }).key).toBe('structure');
    expect(serviceLifeCategory({ materialText: 'Toplotna izolacija EPS', elementType: 'IfcWall' }).key).toBe('structure');
  });
});

describe('operational energy', () => {
  it('multiplies delivered energy by the factor; a missing factor is reported, not zero', () => {
    const op = operationalAnnual([
      { endUse: 'heating', carrier: 'natural_gas', kwhPerYear: 10_000 },
      { endUse: 'lighting', carrier: 'electricity', kwhPerYear: 1_000, factorKgPerKwh: 0.3 },
      { endUse: 'hot_water', carrier: 'district_heating', kwhPerYear: 5_000 },
    ]);
    expect(op.annualKg).toBeCloseTo(10_000 * 0.202 + 300, 9);
    expect(op.missingFactors).toEqual([{ endUse: 'hot_water', carrier: 'district_heating' }]);
    expect(operationalAnnual([]).annualKg).toBeNull();
  });

  it('marks B6 as excluded when no energy is entered', () => {
    const r = computeWholeLife(variant(1, 'V', [comp('s', 1000, null)], null), 20);
    expect(r.annualOperationalKg).toBeNull();
    expect(r.modules.find((m) => m.module === 'B6')!.status).toBe('excluded');
    expect(r.missing.join(' ')).toMatch(/no annual energy/);
  });
});

describe('crossover', () => {
  it('finds the break-even year of the issue example (year 10, tie counts)', () => {
    const a = computeWholeLife(variant(1, 'House A', [comp('s', 20_000, null)], 2_400), 50);
    const b = computeWholeLife(variant(2, 'House B', [comp('s', 32_000, null)], 1_200), 50);
    const c = compareWholeLife(a, b);
    expect(c.crossings).toEqual([{ year: 10, newLeaderId: 2 }]);
    expect(c.breakEvenYear).toBe(10);
    expect(c.advantagePersists).toBe(true);
    expect(c.lowerId).toBe(2);
    expect(c.savingsKg).toBe(48_000);
    expect(c.savingsPct).toBeCloseTo((48_000 / 140_000) * 100, 9);
    expect(c.initialDiffKg).toBe(12_000);
    expect(c.initialDiffPct).toBeCloseTo(60, 9);
    expect(c.annualOperationalDiffKg).toBe(-1_200);
    expect(c.factors[0].key).toBe('operational');
    expect(c.summary).toBe('House B produces 34% less cumulative carbon than House A after 50 years, despite having 60% higher initial embodied emissions. Its carbon break-even occurs in year 10.');
  });

  it('finds a crossing between integer years at the first year the order flips', () => {
    expect(findCrossings([0, 10, 20, 30], [5, 12, 18, 22], [1, 2])).toEqual([{ year: 2, newLeaderId: 2 }]);
  });

  it('reports no crossing when one variant stays lower', () => {
    const a = computeWholeLife(variant(1, 'A', [comp('s', 20_000, null)], 1_000), 30);
    const b = computeWholeLife(variant(2, 'B', [comp('s', 25_000, null)], 1_500), 30);
    const c = compareWholeLife(a, b);
    expect(c.crossings).toEqual([]);
    expect(c.breakEvenYear).toBeNull();
    expect(c.advantagePersists).toBeNull();
    expect(c.lowerId).toBe(1);
    expect(c.summary).toMatch(/A produces .* less .* after 30 years\. It stays lower/);
  });

  it('detects multiple crossings caused by a replacement event', () => {
    // B starts higher and ties A in year 5, then the window replacement in year 15 puts it above A
    // again; its lower operational carbon wins the lead back in year 18. The second replacement
    // (year 30) only produces a tie, which is not a crossing.
    const a = computeWholeLife(variant(1, 'A', [comp('s', 10_000, null)], 1_000), 40);
    const b = computeWholeLife(variant(2, 'B', [comp('s', 7_000, null), comp('window', 5_000, 15)], 600), 40);
    const c = compareWholeLife(a, b);
    expect(c.crossings.map((x) => x.year)).toEqual([5, 15, 18]);
    expect(c.crossings.map((x) => x.newLeaderId)).toEqual([2, 1, 2]);
    expect(c.breakEvenYear).toBe(5);
    expect(c.advantagePersists).toBe(false);
    expect(c.summary).toMatch(/cross 3 times/);
  });

  it('flags a comparison that is not like-for-like', () => {
    const a = computeWholeLife(variant(1, 'A', [comp('s', 10_000, null)], 1_000), 20);
    const b = computeWholeLife(variant(2, 'B', [comp('s', 12_000, null)], null), 20);
    expect(compareWholeLife(a, b).warnings.join(' ')).toMatch(/Module B6 is included for A but excluded for B/);
  });
});

describe('LLM explanation guard', () => {
  it('passes only calculated facts and flags numbers the model made up', async () => {
    const a = computeWholeLife(variant(1, 'House A', [comp('s', 20_000, null)], 2_400), 50);
    const b = computeWholeLife(variant(2, 'House B', [comp('s', 32_000, null)], 1_200), 50);
    const facts = comparisonFacts(compareWholeLife(a, b), a, b);
    expect(facts.break_even_year).toBe(10);
    expect(facts.savings).toBe('48.0 t (34% of the higher total)');
    const answer = {
      explanation: 'House B saves 48.0 t (34%) after 50 years thanks to lower B6 operational carbon of 1.2 t per year.',
      main_contributors: ['Operational energy (B6)'],
      break_even: 'Break-even in year 10.',
      suggestions: ['A heat pump with an assumed COP of 4.5'],
      uncertainties: ['Electricity factor 0.35 kg/kWh in future'],
    };
    const fake = (async () => answer) as unknown as Parameters<typeof explainComparison>[1];
    const got = await explainComparison(facts, fake);
    expect(unsupportedNumbers(got, facts)).toEqual(['4.5', '0.35']);
  });
});
