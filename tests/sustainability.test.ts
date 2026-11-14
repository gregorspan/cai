import { describe, expect, it } from 'vitest';
import { assessScenario } from '@/lib/sustainability/assess';
import { assessCircularity } from '@/lib/sustainability/circularity';
import { co2Category } from '@/lib/sustainability/comfort';
import { focusWins, metricRows, tradeOff } from '@/lib/sustainability/dashboard';
import { emptyProjectInputs, emptyVariantInputs, readVariantInputs, type ProjectInputs, type VariantInputs } from '@/lib/sustainability/inputs';
import { assessLevels } from '@/lib/sustainability/levels';
import { assessRoadmap, pathwayAt } from '@/lib/sustainability/roadmap';
import { buildUpsFrom, lineMassKg } from '@/lib/sustainability/scenario';
import { assessTaxonomy, worst } from '@/lib/sustainability/taxonomy';
import { compareU, elementRole, envelopeSummary, materialClass, referenceLambda, uValue } from '@/lib/sustainability/thermal';
import type { ProjectContext, Scenario } from '@/lib/sustainability/types';

function scenario(over: Partial<Scenario> = {}, inputs: Partial<VariantInputs> = {}): Scenario {
  return {
    id: 1,
    name: 'A',
    totals: { a1a3: 100_000, construction: 5_000, use: 0, eol: 8_000, aToC: 113_000, d: -4_000, perM2A1A3: 250, perM2AToC: 282.5 },
    declared: { product: true, construction: true, use: false, eol: true, d: true },
    coveragePct: 100,
    linesTotal: 10,
    linesIncluded: 10,
    materials: [],
    buildUps: [],
    energy: [],
    inputs: { ...emptyVariantInputs(), ...inputs },
    ...over,
  };
}
const project = (gfaM2: number | null = 400, inputs: Partial<ProjectInputs> = {}): ProjectContext => ({ id: 1, name: 'P', gfaM2, buildingType: null, inputs: { ...emptyProjectInputs(), ...inputs } });

describe('thermal (ISO 6946)', () => {
  it('computes U = 1 / (Rsi + Σd/λ + Rse)', () => {
    const r = uValue(
      [
        { material: 'Beton', thicknessM: 0.2, lambda: 2.0 },
        { material: 'EPS', thicknessM: 0.15, lambda: 0.035 },
      ],
      'horizontal',
    );
    expect(r.rTotal).toBeCloseTo(0.13 + 0.1 + 0.15 / 0.035 + 0.04, 6);
    expect(r.u).toBeCloseTo(1 / r.rTotal!, 6);
    expect(r.u).toBeCloseTo(0.2195, 3);
  });

  it('does not guess insulation conductivity and reports the layer as missing', () => {
    expect(referenceLambda('Toplotna izolacija XPS', 33)).toBeNull();
    const r = uValue([{ material: 'Armirani beton C25/30', thicknessM: 0.2, densityKgM3: 2400 }, { material: 'Toplotna izolacija XPS', thicknessM: 0.12 }], 'down');
    expect(r.u).toBeNull();
    expect(r.missing).toEqual(['Toplotna izolacija XPS']);
    expect(r.layers[0]).toMatchObject({ lambda: 2.3, origin: 'reference' });
  });

  it('prefers user, then IFC, then reference values', () => {
    const layer = { material: 'Križno lepljen les (CLT)', thicknessM: 0.1, densityKgM3: 470, ifcLambda: 0.11 };
    expect(uValue([layer], 'horizontal').layers[0]).toMatchObject({ lambda: 0.11, origin: 'ifc' });
    expect(uValue([{ ...layer, ifcLambda: null }], 'horizontal').layers[0]).toMatchObject({ lambda: 0.12, origin: 'reference' });
    expect(uValue([layer], 'horizontal', { 'Križno lepljen les (CLT)': { lambda: 0.13, source: 'EPD' } }).layers[0]).toMatchObject({ lambda: 0.13, origin: 'user' });
  });

  it('classifies materials and roles', () => {
    expect(materialClass('Lesena vlaknena izolacija')).toBe('insulation');
    expect(materialClass('Armaturno jeklo B500B')).toBe('steel');
    expect(elementRole('IfcWall', 'Notranja nosilna stena')).toBe('internal');
    expect(elementRole('IfcSlab', 'Strešna plošča')).toBe('roof');
    expect(elementRole('IfcSlab', 'Talna plošča')).toBe('ground_floor');
  });

  it('compares before and after a replacement', () => {
    expect(compareU(0.3, 0.2).verdict).toBe('better');
    expect(compareU(0.2, 0.3).verdict).toBe('worse');
    expect(compareU(null, 0.3).verdict).toBe('unknown');
  });

  it('builds envelope build-ups from BOQ rows sharing a GlobalId and skips internal walls', () => {
    const row = (guid: string, desc: string, type: string, mat: string, t: number, i: number) => ({ materialText: mat, description: desc, elementType: type, ifcGlobalId: guid, thicknessM: t, densityKgM3: null, quantity: 100 * t, unit: 'm3', rowIndex: i });
    const ups = buildUpsFrom(
      [
        row('w1', 'Zunanja stena', 'IfcWall', 'Opeka', 0.25, 1),
        row('w1', 'Zunanja stena', 'IfcWall', 'EPS', 0.2, 2),
        row('w2', 'Zunanja stena', 'IfcWall', 'Opeka', 0.25, 3),
        row('w2', 'Zunanja stena', 'IfcWall', 'EPS', 0.2, 4),
        row('n1', 'Notranja stena', 'IfcWall', 'Opeka', 0.12, 5),
        row('n1', 'Notranja stena', 'IfcWall', 'Omet', 0.01, 6),
      ],
      [],
    );
    expect(ups).toHaveLength(1);
    expect(ups[0]).toMatchObject({ role: 'external_wall', count: 2, areaM2: 200 });
    const env = envelopeSummary(ups, { Opeka: { lambda: 0.5, source: 'x' }, EPS: { lambda: 0.04, source: 'x' } });
    expect(env.uaComplete).toBe(true);
    expect(env.ua).toBeCloseTo(200 / (0.13 + 0.5 + 5 + 0.04), 6);
  });

  it('computes mass only when the line converts to kg', () => {
    expect(lineMassKg({ quantity: 2, unit: 'm3', thicknessM: null, densityKgM3: 2400 })).toBe(4800);
    expect(lineMassKg({ quantity: 10, unit: 'm2', thicknessM: 0.1, densityKgM3: 500 })).toBe(500);
    expect(lineMassKg({ quantity: 10, unit: 'm2', thicknessM: null, densityKgM3: 500 })).toBeNull();
  });
});

describe('EU Taxonomy 7.1', () => {
  const p = (values: Record<string, unknown>, gfa: number | null = 400) => project(gfa, { values: values as ProjectInputs['values'] });

  it('passes PED only when at least 10% below NZEB and never assumes missing data', () => {
    const find = (r: ReturnType<typeof assessTaxonomy>) => r.checks.find((c) => c.id === 'sc1-ped')!.status;
    expect(find(assessTaxonomy(p({ 'p.nzeb': 100 }), scenario({}, { values: { 'energy.primary': 90 } })))).toBe('passed');
    expect(find(assessTaxonomy(p({ 'p.nzeb': 100 }), scenario({}, { values: { 'energy.primary': 91 } })))).toBe('failed');
    expect(find(assessTaxonomy(p({}), scenario({}, { values: { 'energy.primary': 50 } })))).toBe('missing');
  });

  it('applies the 5000 m² criteria only to large buildings', () => {
    const small = assessTaxonomy(p({}, 400), scenario());
    expect(small.checks.find((c) => c.id === 'sc2-airtightness')!.status).toBe('not_applicable');
    const large = assessTaxonomy(p({}, 6000), scenario());
    expect(large.checks.find((c) => c.id === 'sc3-gwp-calc')!.status).toBe('missing'); // B modules not declared
    expect(assessTaxonomy(p({}, null), scenario()).checks.find((c) => c.id === 'sc2-airtightness')!.status).toBe('missing');
  });

  it('checks water flow limits', () => {
    const v = { 'tax.water_tap': 5, 'tax.water_shower': 9, 'tax.water_wc_full': 6, 'tax.water_wc_avg': 3, 'tax.water_urinal': 1 };
    expect(assessTaxonomy(p({}), scenario({}, { values: v })).checks.find((c) => c.id === 'dnsh-water')!.status).toBe('failed');
    expect(assessTaxonomy(p({ 'p.residential': true }), scenario({}, { values: v })).checks.find((c) => c.id === 'dnsh-water')!.status).toBe('not_applicable');
  });

  it('separates eligibility from alignment', () => {
    expect(assessTaxonomy(p({ 'p.new_construction': false }), scenario()).alignment).toBe('not_eligible');
    expect(assessTaxonomy(p({ 'p.new_construction': true }), scenario()).alignment).toBe('incomplete');
    const r = assessTaxonomy(p({ 'p.new_construction': true, 'p.nzeb': 100 }), scenario({}, { values: { 'energy.primary': 120 } }));
    expect(r.alignment).toBe('not_aligned');
    expect(r.checks.find((c) => c.id === 'ms')!.status).toBe('not_assessed');
    expect(worst(['passed', 'not_applicable'])).toBe('passed');
  });
});

describe('Level(s)', () => {
  it('represents all 16 indicators and reuses the LCA for 1.2', () => {
    const l = assessLevels(project(400), scenario());
    expect(l).toHaveLength(16);
    expect(new Set(l.map((x) => x.macro))).toEqual(new Set([1, 2, 3, 4, 5, 6]));
    const gwp = l.find((x) => x.code === '1.2')!;
    expect(gwp.value).toBeCloseTo(113_000 / 400 / 50, 6);
    expect(gwp.status).toBe('partial'); // B not declared
    expect(l.find((x) => x.code === '3.1')!.status).toBe('unavailable');
    for (const x of l) expect(x.methodology.length).toBeGreaterThan(0);
  });
});

describe('circularity', () => {
  const mat = (materialText: string, massKg: number | null) => ({ materialText, cls: materialClass(materialText), massKg, a1a3Kg: 1, declaresD: false, declaresC: false, epdName: null, serviceLifeYears: null, serviceLifeSource: '', lines: 1 });
  it('weights by mass over known data and makes no claims without data', () => {
    const empty = assessCircularity(scenario({ materials: [mat('Beton', 900), mat('Jeklo', 100)] }));
    expect(empty.recyclable.pct).toBeNull();
    const c = assessCircularity(scenario({ materials: [mat('Beton', 900), mat('Jeklo', 100)] }, { materials: { Jeklo: { recycledPct: 80, recyclable: true, connection: 'mechanical' }, Beton: { connection: 'cast' } } }));
    expect(c.recycledContent).toEqual({ pct: 80, coveragePct: 10 });
    expect(c.reversible.pct).toBeCloseTo(10, 6);
    expect(c.reusable.pct).toBeNull();
  });
});

describe('comfort', () => {
  it('maps CO₂ to EN 16798-1 categories', () => {
    expect(co2Category(500).label).toBe('Category I');
    expect(co2Category(800).label).toBe('Category II');
    expect(co2Category(1400).label).toMatch(/IV/);
  });
});

describe('2050 roadmap', () => {
  const energy = [{ endUse: 'heating' as const, carrier: 'electricity' as const, kwhPerYear: 10_000, factorKgPerKwh: 0.2 }];
  it('projects constant and decarbonising operational carbon separately from embodied', () => {
    const r = assessRoadmap(scenario({ energy }), project(100, { values: { 'p.grid_2050': 0 } }), 2026);
    expect(r.years[0]).toMatchObject({ year: 2026, opConstKg: 2000, intensityConst: 20 });
    expect(r.years.at(-1)!.opDecarbKg).toBeCloseTo(0, 6);
    expect(r.cumulativeConstKg).toBeCloseTo(2000 * 25, 6);
    expect(r.embodiedUpfrontKg).toBe(105_000);
  });
  it('finds the first year above a pathway and flags fossil fuels', () => {
    const pathway = { name: 'P', source: 'test', points: [{ year: 2026, value: 25 }, { year: 2050, value: 1 }] };
    expect(pathwayAt(pathway, 2038)).toBeCloseTo(13, 6);
    const r = assessRoadmap(scenario({ energy: [...energy, { endUse: 'hot_water', carrier: 'natural_gas', kwhPerYear: 100 }] }), project(100, { pathway }), 2026);
    expect(r.strandingConst).toBe(2031);
    expect(r.fossilOnSite).toEqual(['natural_gas']);
    expect(assessRoadmap(scenario(), project(100), 2026).cumulativeConstKg).toBeNull();
  });
});

describe('integrated dashboard', () => {
  const p = project(400);
  const a = assessScenario(p, scenario({ id: 1, name: 'Concrete' }, { values: { 'comfort.overheat': 2 } }), 2026);
  const b = assessScenario(p, scenario({ id: 2, name: 'Timber', totals: { ...scenario().totals, perM2A1A3: 150 } }, { values: { 'comfort.overheat': 6 } }), 2026);
  const rows = metricRows([a, b], p);
  it('marks the best scenario and keeps missing values missing', () => {
    const gwp = rows.find((r) => r.def.key === 'gwp_a1a3')!;
    expect(gwp.best).toEqual([2]);
    expect(gwp.explanation).toMatch(/Timber is lower than Concrete by 100 kg CO₂e\/m²/);
    const water = rows.find((r) => r.def.key === 'water')!;
    expect(water.values.every((v) => v.quality === 'missing' && v.value === null)).toBe(true);
    expect(water.best).toEqual([]);
  });
  it('detects an environment vs comfort conflict', () => {
    const t = tradeOff(rows, 1, 2)!;
    expect(t.bBetter).toContain('Embodied carbon A1–A3');
    expect(t.nebConflict).toMatch(/Timber performs better environmentally, but Concrete is better for occupants/);
  });
  it('counts wins per focus without a combined score', () => {
    expect(focusWins(rows, ['L4']).find((w) => w.id === 1)).toMatchObject({ wins: 1, of: 1 });
  });
});

describe('inputs', () => {
  it('falls back to empty inputs for unreadable JSON', () => {
    expect(readVariantInputs({ values: 'nope' })).toEqual(emptyVariantInputs());
    expect(readVariantInputs(null).assemblies).toEqual([]);
  });
});
