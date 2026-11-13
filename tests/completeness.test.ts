import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parseBoq } from '@/lib/import/boq';
import { parseIfc } from '@/lib/import/ifc';
import { computeLine, computeVariant, type EngineEpd, type EngineLine } from '@/lib/calc/engine';
import { assessCompleteness, assignPriority, estimateRange, materialCategory, type CompletenessInput, type ElementFact } from '@/lib/completeness/detect';
import { compareCompleteness, comparisonGap } from '@/lib/completeness/compare';
import { explainAssessment, inventedNumbers, ExplanationRejected } from '@/lib/completeness/explain';
import { buildFacts } from '@/lib/completeness/facts';
import { MATERIAL_CATEGORIES, PRIORITY_RULES } from '@/lib/completeness/config';
import { concreteVariantLines } from './helpers';

vi.mock('@/lib/ai/llm', () => ({ callTool: vi.fn(async () => { throw new Error('live LLM call in a test'); }) }));

const TODAY = '2026-11-13';

const epd = (over: Partial<EngineEpd> = {}): EngineEpd => ({
  source: 'quarry',
  externalId: 'x',
  productName: 'Test EPD',
  declaredUnit: 'm3',
  declaredUnitAmount: 1,
  densityKgM3: null,
  validUntil: '2030-01-01',
  stages: { 'A1-A3': 300, A4: 5, C3: 2, C4: 1, D: -10 },
  qualityFlags: [],
  ...over,
});

let nextId = 1;
const line = (over: Partial<EngineLine> = {}): EngineLine => {
  const id = nextId++;
  return {
    lineItemId: id,
    rowIndex: id,
    description: 'Wall',
    materialText: 'Armirani beton C25/30',
    elementType: 'IfcWall',
    quantity: 10,
    unit: 'm3',
    thicknessM: 0.2,
    densityKgM3: 2400,
    match: { status: 'confirmed', confidence: 1, epd: epd() },
    ...over,
  };
};

function input(lines: EngineLine[], over: Partial<CompletenessInput> = {}): CompletenessInput {
  return {
    lines: lines.map((l) => computeLine(l)),
    lineFacts: lines.map((l) => ({ lineItemId: l.lineItemId, ifcGlobalId: null, buildUp: false, proposedLayers: 0 })),
    elements: null,
    stageScope: 'A1-A3',
    today: TODAY,
    ...over,
  };
}

describe('reference ranges', () => {
  it('categorises the hackathon materials', () => {
    expect(materialCategory('Armaturno jeklo B500B')?.key).toBe('rebar');
    expect(materialCategory('Armirani beton C25/30')?.key).toBe('concrete');
    expect(materialCategory('Lesen okenski okvir (smreka)')?.key).toBe('window_frame');
    expect(materialCategory('Križno lepljen les (CLT)')?.key).toBe('timber');
    expect(materialCategory('Lesena vlaknena izolacija')?.key).toBe('wood_fibre');
    expect(materialCategory('Apneno-cementni omet')?.key).toBe('gypsum');
    expect(materialCategory('Prodec')?.key).toBe('gravel');
    expect(materialCategory('Unobtainium')).toBeNull();
  });

  it('every category range is ordered and finite', () => {
    for (const c of MATERIAL_CATEGORIES) {
      for (const r of [c.kgCo2ePerKg, c.densityKgM3, c.kgCo2ePerM2]) if (r) expect(r[0]).toBeLessThanOrEqual(r[1]);
    }
  });

  it('estimates concrete in m³ from the stated density', () => {
    const r = estimateRange({ material: 'beton', quantity: 10, unit: 'm3', densityKgM3: 2400 });
    expect(r.kind).toBe('range');
    if (r.kind === 'range') {
      expect(r.lowKg).toBeCloseTo(10 * 2400 * 0.08);
      expect(r.highKg).toBeCloseTo(10 * 2400 * 0.25);
      expect(r.reference).toMatch(/ICE/);
    }
  });

  it('uses the typical density range when none is stated', () => {
    const r = estimateRange({ material: 'beton', quantity: 1, unit: 'm3' });
    expect(r).toMatchObject({ kind: 'range', lowKg: 2200 * 0.08, highKg: 2500 * 0.25 });
  });

  it('keeps biogenic timber ranges signed (low below zero)', () => {
    const r = estimateRange({ material: 'CLT', quantity: 1, unit: 'm3', densityKgM3: 470 });
    expect(r.kind === 'range' && r.lowKg < 0 && r.highKg > 0).toBe(true);
  });

  it('returns unknown rather than inventing a value', () => {
    expect(estimateRange({ material: 'Unobtainium', quantity: 1, unit: 'm3' }).kind).toBe('unknown');
    expect(estimateRange({ material: 'beton', quantity: 5, unit: 'm2' }).kind).toBe('unknown'); // no thickness
    expect(estimateRange({ material: 'PVC okenski okvir', quantity: 5, unit: 'm2' }).kind).toBe('unknown'); // no documented range
    expect(estimateRange({ material: 'beton', quantity: 5, unit: 'pcs' }).kind).toBe('unknown');
    expect(estimateRange({ material: 'beton', quantity: 0, unit: 'm3' }).kind).toBe('unknown');
  });

  it('estimates glazing per m² when no thickness is given', () => {
    expect(estimateRange({ material: 'Troslojno izolacijsko steklo', quantity: 2, unit: 'm2' })).toMatchObject({ kind: 'range', lowKg: 72, highKg: 170 });
  });
});

describe('priority rules', () => {
  const base = { code: 'no_epd' as const, structural: false, countedTotalKg: 100_000 };

  it('unknown impact is never low priority', () => {
    expect(assignPriority({ ...base, swingKg: null }).priority).toBe('medium');
    expect(assignPriority({ ...base, swingKg: null, structural: true }).priority).toBe('high');
    // even an issue type whose minimum is low
    expect(assignPriority({ ...base, code: 'quantity_mismatch_ifc', swingKg: null }).priority).not.toBe('low');
    expect(assignPriority({ ...base, swingKg: null }).reason).toMatch(/never low/);
  });

  it('classifies by share of the counted total', () => {
    expect(assignPriority({ ...base, swingKg: 100_000 * PRIORITY_RULES.highShare }).priority).toBe('high');
    expect(assignPriority({ ...base, swingKg: 2_000 }).priority).toBe('medium');
    expect(assignPriority({ ...base, swingKg: 500 }).priority).toBe('low');
  });

  it('is high when it could close the gap to another variant', () => {
    const p = assignPriority({ ...base, swingKg: 500, comparisonGapKg: 400 });
    expect(p.priority).toBe('high');
    expect(p.reason).toMatch(/gap to another variant/);
  });

  it('is high when nothing is counted yet', () => {
    expect(assignPriority({ ...base, swingKg: 1, countedTotalKg: 0 }).priority).toBe('high');
  });

  it('applies the per-type minimum without lowering', () => {
    expect(assignPriority({ ...base, code: 'possible_duplicate', swingKg: 1 }).priority).toBe('medium');
    expect(assignPriority({ ...base, code: 'possible_duplicate', swingKg: 50_000 }).priority).toBe('high');
  });
});

describe('detection', () => {
  it('finds no issue on a confirmed, clean line', () => {
    const a = assessCompleteness(input([line()]));
    expect(a.issues).toEqual([]);
    expect(a.summary.complete).toBe(true);
    expect(a.summary.gwp.verifiedKg).toBeCloseTo(3000);
    expect(a.summary.gwp.assumedKg).toBe(0);
  });

  it('detects missing density, thickness, EPD, quantity and incompatible units', () => {
    const lines = [
      line(), // clean, counted
      line({ densityKgM3: null, match: { status: 'confirmed', confidence: 1, epd: epd({ declaredUnit: 'kg' }) } }),
      line({ materialText: 'Podložni beton', unit: 'm2', quantity: 50, thicknessM: null, match: { status: 'confirmed', confidence: 1, epd: epd({ declaredUnit: 'm3' }) } }),
      line({ materialText: 'Toplotna izolacija EPS', match: { status: 'no_match', confidence: 0, epd: null } }),
      line({ quantity: 0 }),
      line({ materialText: 'Sidro', unit: 'pcs', match: { status: 'confirmed', confidence: 1, epd: epd({ declaredUnit: 'm3' }) } }),
      line({ match: { status: 'confirmed', confidence: 1, epd: epd({ stages: { A4: 1 } }) } }),
      line({ match: { status: 'needs_review', confidence: 0.5, epd: epd() } }),
    ];
    const a = assessCompleteness(input(lines));
    const codes = a.issues.map((i) => i.code).sort();
    expect(codes).toEqual(['gwp_factor_incompatible', 'gwp_factor_missing', 'match_needs_review', 'missing_density', 'missing_quantity', 'missing_thickness', 'no_epd'].sort());
    const density = a.issues.find((i) => i.code === 'missing_density')!;
    expect(density.missingFields).toEqual(['density']);
    expect(density.counted).toBe(false);
    expect(density.scope).toMatchObject({ kind: 'line', lineItemId: lines[1].lineItemId });
    expect(density.advice.supply).toBe('density');
    expect(density.advice.where).toBeTruthy();
    // no thickness on an area: concrete without thickness cannot be bounded → unknown → not low
    const thick = a.issues.find((i) => i.code === 'missing_thickness')!;
    expect(thick.impact.kind).toBe('unknown');
    expect(thick.priority).toBe('high'); // structural wall
    // the review match has a range around its EPD result
    const review = a.issues.find((i) => i.code === 'match_needs_review')!;
    expect(review.impact).toMatchObject({ kind: 'range', lowKg: 2100, highKg: 3900 });
    for (const i of a.issues) {
      if (i.impact.kind === 'unknown') expect(i.priority).not.toBe('low');
      expect(i.advice.why && i.advice.effect && i.advice.where && i.advice.missing).toBeTruthy();
    }
  });

  it('reports counted values that rest on assumptions', () => {
    const a = assessCompleteness(
      input([
        line({ match: { status: 'auto', confidence: 0.9, epd: epd() } }),
        line({ match: { status: 'confirmed', confidence: 1, epd: epd({ validUntil: '2020-01-01', qualityFlags: ['generic_dataset'] }) } }),
      ])
    );
    const u = a.issues.filter((i) => i.code === 'factor_uncertain');
    expect(u).toHaveLength(2);
    expect(u.every((i) => i.counted)).toBe(true);
    expect(u[0].missingFields.concat(u[1].missingFields)).toEqual(expect.arrayContaining(['unconfirmed_match', 'expired', 'generic_dataset']));
    // swing = 30 % (unconfirmed) and 20 % (generic) of 3000 kg
    expect(u.map((i) => Math.round(i.swingKg!)).sort()).toEqual([600, 900]);
    expect(a.summary.gwp.verifiedKg).toBe(0);
    expect(a.summary.gwp.assumedKg).toBeCloseTo(6000);
  });

  it('flags build-up rows that are not split', () => {
    const l = line();
    const inp = input([l]);
    inp.lineFacts[0].buildUp = true;
    const a = assessCompleteness(inp);
    expect(a.issues.map((i) => i.code)).toEqual(['layers_missing']);
    expect(a.issues[0].priority).not.toBe('low');
  });

  it('flags IFC elements without a bill-of-quantities line or material', () => {
    const l = line();
    const els: ElementFact[] = [
      { globalId: 'A', ifcType: 'IfcWall', label: 'W1', materialNames: ['Beton'], volumeM3: 5, areaM2: 25, lineItemIds: [l.lineItemId] },
      { globalId: 'B', ifcType: 'IfcSlab', label: 'S1', materialNames: ['Beton'], volumeM3: 4, areaM2: null, lineItemIds: [] },
      { globalId: 'C', ifcType: 'IfcBuildingElementProxy', label: 'P', materialNames: [], volumeM3: null, areaM2: null, lineItemIds: [] },
    ];
    const a = assessCompleteness(input([l], { elements: els }));
    const b = a.issues.find((i) => i.id === 'element_not_in_boq:element:B')!;
    expect(b.impact).toMatchObject({ kind: 'range', lowKg: 4 * 2200 * 0.08, highKg: 4 * 2500 * 0.25 });
    const c = a.issues.find((i) => i.id === 'element_no_material:element:C')!;
    expect(c.missingFields).toEqual(['bill-of-quantities line', 'material', 'quantity']);
    expect(c.impact.kind).toBe('unknown');
    expect(c.priority).toBe('medium');
    expect(a.summary.elements).toMatchObject({ source: 'ifc', total: 3, assessed: 1 });
    expect(a.summary.missingQuantities).toBe(1);
    expect(a.summary.complete).toBe(false);
  });

  it('detects possible duplicates, IFC volume mismatches and mixed units', () => {
    const a1 = line();
    const a2 = line({ rowIndex: 99 });
    const b = line({ materialText: 'Armirani beton C25/30', unit: 'kg', quantity: 1000, match: { status: 'confirmed', confidence: 1, epd: epd({ declaredUnit: 'kg', stages: { 'A1-A3': 0.1 } }) } });
    const inp = input([a1, a2, b], {
      elements: [{ globalId: 'G', ifcType: 'IfcWall', label: 'W', materialNames: ['beton'], volumeM3: 10, areaM2: 50, lineItemIds: [a1.lineItemId, a2.lineItemId] }],
    });
    inp.lineFacts[0].ifcGlobalId = 'G';
    inp.lineFacts[1].ifcGlobalId = 'G';
    const a = assessCompleteness(inp);
    const codes = a.issues.map((i) => i.code);
    expect(codes).toContain('possible_duplicate');
    expect(codes).toContain('quantity_mismatch_ifc'); // 20 m³ in the BOQ vs 10 m³ in IFC
    expect(codes).toContain('mixed_units');
    const dup = a.issues.find((i) => i.code === 'possible_duplicate')!;
    expect(dup.scope).toMatchObject({ lineItemId: a2.lineItemId });
    expect(dup.impact).toMatchObject({ kind: 'range', lowKg: 0, highKg: 3000 });
  });

  it('reports long-term checks as not applicable without a long-term assessment', () => {
    const a = assessCompleteness(input([line()]));
    expect(a.summary.longTerm.status).toBe('not_applicable');
    expect(a.issues.some((i) => i.category === 'long_term')).toBe(false);
  });

  it('reports missing service life and operational energy when a long-term assessment exists', () => {
    const l1 = line();
    const l2 = line();
    const a = assessCompleteness(input([l1, l2], { longTerm: { serviceLifeYears: { [l1.lineItemId]: 60 }, operationalEnergyKwhPerYear: null } }));
    const codes = a.issues.map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['operational_energy_missing', 'energy_factor_missing', 'service_life_missing']));
    expect(a.issues.filter((i) => i.code === 'service_life_missing')).toHaveLength(1);
    expect(a.issues.find((i) => i.code === 'operational_energy_missing')!.priority).toBe('high');
    expect(a.summary.longTerm.status).toBe('incomplete');
    const ok = assessCompleteness(input([line()], { longTerm: { serviceLifeYears: { [nextId - 1]: 50 }, operationalEnergyKwhPerYear: 1000, energyEmissionFactorKgPerKwh: 0.25 } }));
    expect(ok.summary.longTerm.status).toBe('complete');
  });

  it('reports undeclared life-cycle stages when all stages are shown', () => {
    const a = assessCompleteness(input([line()], { stageScope: 'all' }));
    const s = a.issues.find((i) => i.code === 'stages_missing')!;
    expect(s.missingFields).toEqual(expect.arrayContaining(['A5', 'B1', 'C1']));
    expect(s.missingFields).not.toContain('A4');
    expect(a.summary.complete).toBe(false);
  });

  it('builds facts from rows: build-ups, proposed layers and element links', () => {
    const f = buildFacts(
      [
        { id: 1, ifcGlobalId: 'G', materialText: 'AB 20 cm + EPS 15 cm', description: 'stena', unit: 'm2' },
        { id: 2, ifcGlobalId: null, materialText: 'beton', description: 'beton', unit: 'm3' },
      ],
      [{ lineItemId: 1, confirmed: false }, { lineItemId: 1, confirmed: false }],
      [{ globalId: 'G', ifcType: 'IfcWall', tag: 'W1', name: null, materialNames: [], volumeM3: 1, areaM2: 5, lineItemId: 2 }]
    );
    expect(f.lineFacts).toEqual([
      { lineItemId: 1, ifcGlobalId: 'G', buildUp: true, proposedLayers: 2 },
      { lineItemId: 2, ifcGlobalId: null, buildUp: false, proposedLayers: 0 },
    ]);
    expect(f.elements![0]).toMatchObject({ label: 'W1', lineItemIds: [1, 2] });
    expect(buildFacts([], [], []).elements).toBeNull();
  });
});

describe('completeness summary', () => {
  it('separates element coverage from GWP coverage', () => {
    const lines = [
      line({ quantity: 100 }), // 30 000 kg counted
      line({ materialText: 'Armaturno jeklo B500B', quantity: 1, densityKgM3: 7850, match: { status: 'no_match', confidence: 0, epd: null } }),
      line({ materialText: 'Unobtainium', match: { status: 'no_match', confidence: 0, epd: null } }),
    ];
    const s = assessCompleteness(input(lines)).summary;
    expect(s.lines).toMatchObject({ total: 3, included: 1 });
    expect(s.elements).toMatchObject({ source: 'boq', total: 3, assessed: 1 });
    expect(s.unmatchedMaterials).toBe(2);
    expect(s.gwp.countedKg).toBeCloseTo(30_000);
    expect(s.gwp.estimatedMissing).toMatchObject({ items: 1, lowKg: 7850 * 0.4, highKg: 7850 * 2.0 });
    expect(s.gwp.unknownItems).toBe(1);
    // element coverage is 33 %, GWP coverage is much higher
    expect(s.elements.pct).toBeCloseTo(100 / 3);
    expect(s.gwp.coveragePct!.low).toBeCloseTo((30_000 / (30_000 + 15_700)) * 100);
    expect(s.gwp.coveragePct!.high).toBeCloseTo((30_000 / (30_000 + 3_140)) * 100);
    expect(s.complete).toBe(false);
    expect(s.incompleteReasons[0]).toMatch(/2 of 3 material lines are not counted/);
    expect(s.byPriority.high + s.byPriority.medium + s.byPriority.low).toBe(2);
  });

  it('works on the real concrete variant', async () => {
    const lines = await concreteVariantLines();
    const result = computeVariant(lines);
    const a = assessCompleteness({
      lines: result.lines,
      lineFacts: lines.map((l) => ({ lineItemId: l.lineItemId, ifcGlobalId: null, buildUp: false, proposedLayers: 0 })),
      elements: null,
      stageScope: 'all',
      today: TODAY,
    });
    expect(a.summary.gwp.countedKg).toBeCloseTo(result.totals['A1-A3']);
    expect(a.summary.lines.included).toBe(result.coverage.linesIncluded);
    expect(a.summary.gwp.verifiedKg + a.summary.gwp.assumedKg).toBeCloseTo(a.summary.gwp.countedKg);
    for (const i of a.issues) {
      if (i.impact.kind === 'range') {
        expect(Number.isFinite(i.impact.lowKg) && Number.isFinite(i.impact.highKg)).toBe(true);
        expect(i.impact.lowKg).toBeLessThanOrEqual(i.impact.highKg);
      } else expect(i.priority).not.toBe('low');
    }
    // issues are sorted high → low
    const order = { high: 2, medium: 1, low: 0 };
    for (let k = 1; k < a.issues.length; k++) expect(order[a.issues[k - 1].priority]).toBeGreaterThanOrEqual(order[a.issues[k].priority]);
    expect(new Set(a.issues.map((i) => i.id)).size).toBe(a.issues.length);
  });
});

describe('comparison across variants', () => {
  const summaryOf = (lines: EngineLine[], over: Partial<CompletenessInput> = {}) => assessCompleteness(input(lines, over)).summary;

  it('computes the gap to the closest other variant', () => {
    expect(comparisonGap(100, [150, 80])).toBe(20);
    expect(comparisonGap(100, [])).toBeNull();
  });

  it('warns when missing data could change which variant is lower', () => {
    const a = summaryOf([line({ quantity: 10 }), line({ materialText: 'Armaturno jeklo', quantity: 1, match: { status: 'no_match', confidence: 0, epd: null } })]);
    const b = summaryOf([line({ quantity: 11 })]);
    const w = compareCompleteness([{ id: 1, name: 'A', summary: a }, { id: 2, name: 'B', summary: b }]);
    expect(w.find((x) => x.kind === 'ranking')?.text).toMatch(/could change the order/);
  });

  it('says the order cannot be confirmed when an impact is unknown', () => {
    const a = summaryOf([line({ quantity: 10 }), line({ materialText: 'Unobtainium', match: { status: 'no_match', confidence: 0, epd: null } })]);
    const b = summaryOf([line({ quantity: 50 })]);
    const w = compareCompleteness([{ id: 1, name: 'A', summary: a }, { id: 2, name: 'B', summary: b }]);
    expect(w.find((x) => x.kind === 'ranking')?.text).toMatch(/cannot be confirmed/);
  });

  it('does not warn about the ranking when the gap is larger than any missing data', () => {
    const a = summaryOf([line({ quantity: 10 })]);
    const b = summaryOf([line({ quantity: 50 })]);
    const w = compareCompleteness([{ id: 1, name: 'A', summary: a }, { id: 2, name: 'B', summary: b }]);
    expect(w.some((x) => x.kind === 'ranking')).toBe(false);
    expect(w.find((x) => x.kind === 'long_term')?.text).toMatch(/break-even/);
  });

  it('warns about different boundaries, data quality and missing long-term inputs', () => {
    const a = summaryOf([line()], { stageScope: 'all', longTerm: { operationalEnergyKwhPerYear: 1, energyEmissionFactorKgPerKwh: null, serviceLifeYears: {} } });
    const b = summaryOf([line({ match: { status: 'auto', confidence: 0.9, epd: epd({ stages: { 'A1-A3': 300, A4: 1, A5: 1 } }) } })], { stageScope: 'all' });
    const kinds = compareCompleteness([{ id: 1, name: 'A', summary: a }, { id: 2, name: 'B', summary: b }]).map((x) => x.kind);
    expect(kinds).toEqual(expect.arrayContaining(['boundary', 'data_quality', 'long_term']));
  });
});

describe('LLM explanation guard', () => {
  it('finds numbers that are not in the input', () => {
    expect(inventedNumbers('Concrete row 12 has 3000 kg; assume 2400 kg/m3.', '{"row":12,"kg":3000}')).toEqual(['2400']);
    expect(inventedNumbers('Fix the top 3 issues first.', '{}')).toEqual([]);
  });

  it('rejects an explanation that invents a value and drops unknown issue ids', async () => {
    const a = assessCompleteness(input([line({ densityKgM3: null, match: { status: 'confirmed', confidence: 1, epd: epd({ declaredUnit: 'kg' }) } })]));
    const id = a.issues[0].id;
    const ok = vi.fn(async () => ({ summary: 'One line lacks a density.', next_steps: [{ issue_id: id, text: 'Ask the supplier for the density.' }, { issue_id: 'made-up', text: 'x' }] }) as never);
    const out = await explainAssessment(a, ok);
    expect(out.next_steps.map((s) => s.issue_id)).toEqual([id]);
    const bad = vi.fn(async () => ({ summary: 'Use a density of 2350 kg/m3.', next_steps: [] }) as never);
    await expect(explainAssessment(a, bad)).rejects.toBeInstanceOf(ExplanationRejected);
  });
});

describe('real hackathon model', () => {
  it('links every IFC element of the concrete variant and finds no consistency problems', async () => {
    const boq = await parseBoq(readFileSync('data/hackathon/popis_Stavba_M_A_beton.xlsx'));
    const ifc = await parseIfc(readFileSync('data/hackathon/Stavba_M_A_beton.ifc'));
    const lines = await concreteVariantLines();
    const rows = boq.items.map((it, i) => ({ id: i + 1, ifcGlobalId: it.ifcGlobalId, materialText: it.materialText, description: it.description, unit: it.unit }));
    const facts = buildFacts(rows, [], ifc.elements.map((e) => ({ ...e, lineItemId: null })));
    const a = assessCompleteness({ lines: computeVariant(lines).lines, ...facts, stageScope: 'all', today: TODAY });
    expect(a.summary.elements).toMatchObject({ source: 'ifc', total: 44 });
    // Every element is in the BOQ; layers on both faces of a wall ("sloj 1" / "sloj 3") are not duplicates;
    // the BOQ layer volumes add up to the IFC element volumes.
    expect(a.issues.filter((i) => i.category === 'consistency' || i.category === 'ifc')).toEqual([]);
    // Unmatched materials in this fixture set (only 4 materials have EPD fixtures) are all detected.
    const uncounted = a.summary.lines.total - a.summary.lines.included;
    expect(a.issues.filter((i) => i.code === 'no_epd')).toHaveLength(uncounted);
  });
});
