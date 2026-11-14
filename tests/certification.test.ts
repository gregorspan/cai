import { describe, expect, it } from 'vitest';
import { computeVariant, type EngineEpd, type EngineLine } from '@/lib/calc/engine';
import { LEED_V5_BDC_NC } from '@/lib/certification/catalogs/leed-v5-bdc-nc';
import { SYSTEMS, getScheme } from '@/lib/certification/catalogs';
import { evaluateCriterion, evaluateScheme, type EvaluationInput } from '@/lib/certification/evaluate';
import { achievablePoints, criterionPoints, forecast, pathwayPoints, totals } from '@/lib/certification/scoring';
import { assess, scenarioImpact } from '@/lib/certification/assessment';
import { embodiedHotspots, leedMaterialCategory, scopeOf, wblcaBand } from '@/lib/certification/rules/embodied-carbon';
import { emptyState, type CriterionState, type EvidenceItem } from '@/lib/certification/types';

const TODAY = '2026-11-14';
const scheme = LEED_V5_BDC_NC;
const crit = (code: string) => scheme.criteria.find((c) => c.code === code)!;
const ctx = { projectId: 1, designVariantId: 10, certificationHref: '/projects/1/certification' };

const epd = (over: Partial<EngineEpd> = {}): EngineEpd => ({
  source: 'quarry',
  externalId: 'x',
  productName: 'EPD',
  declaredUnit: 'm3',
  declaredUnitAmount: 1,
  densityKgM3: null,
  validUntil: '2030-01-01',
  stages: { 'A1-A3': 250 },
  qualityFlags: [],
  ...over,
});
let id = 1;
const line = (materialText: string, elementType: string, a1a3PerM3: number | null, qty = 10): EngineLine => {
  const n = id++;
  return {
    lineItemId: n,
    rowIndex: n,
    description: elementType,
    materialText,
    elementType,
    quantity: qty,
    unit: 'm3',
    densityKgM3: 2400,
    match: a1a3PerM3 === null ? null : { status: 'confirmed', confidence: 1, epd: epd({ externalId: materialText, productName: materialText, stages: { 'A1-A3': a1a3PerM3 } }) },
  };
};
const design = (lines: EngineLine[], variantId = 10, variantName = 'A_beton') => ({ variantId, variantName, result: computeVariant(lines) });

function input(over: Partial<EvaluationInput> = {}): EvaluationInput {
  return { scheme, states: new Map(), evidence: [], design: null, baseline: null, allStages: false, today: TODAY, ...over };
}
const state = (code: string, over: Partial<CriterionState>): [string, CriterionState] => [code, { ...emptyState(code), ...over }];
const evidence = (over: Partial<EvidenceItem>): EvidenceItem => ({
  id: 1,
  criterionCode: 'EAc3',
  requirementId: 'EAc3-documentation',
  evidenceType: 'document',
  filename: 'x.pdf',
  verification: 'submitted',
  extractedValues: null,
  sourcePage: null,
  declaration: null,
  reviewerId: null,
  updatedAt: TODAY,
  ...over,
});

const completeLines = () => [
  line('Armirani beton C25/30', 'IfcSlab', 300, 100),
  line('Armaturno jeklo B500B', 'IfcSlab', 9000, 1),
  line('Toplotna izolacija EPS', 'IfcWall', 80, 20),
  line('Troslojno izolacijsko steklo', 'IfcWindow', 60, 2),
];
const mrp2Answers = (hotspotKeys: string[]) =>
  state('MRp2', { data: { scopeConfirmed: true, hardscape: 'none_in_project', strategies: Object.fromEntries(hotspotKeys.map((k) => [k, 'Considered lower-clinker mixes and reduced spans.'])) } });

describe('LEED v5 BD+C NC catalog', () => {
  it('has 110 points, every category maximum matches its credits, and prerequisites carry no points', () => {
    const credits = scheme.criteria.filter((c) => c.type === 'credit');
    expect(credits.reduce((a, c) => a + (c.maxPoints ?? 0), 0)).toBe(110);
    expect(scheme.totalPoints).toBe(110);
    for (const cat of scheme.categories) expect(credits.filter((c) => c.categoryCode === cat.code).reduce((a, c) => a + (c.maxPoints ?? 0), 0)).toBe(cat.maxPoints);
    for (const p of scheme.criteria.filter((c) => c.type === 'prerequisite')) {
      expect(p.maxPoints).toBeNull();
      expect(p.pathways.every((w) => w.points === null)).toBe(true);
    }
  });
  it('has unique codes, official sources and the documented levels', () => {
    expect(new Set(scheme.criteria.map((c) => c.code)).size).toBe(scheme.criteria.length);
    expect(scheme.criteria.filter((c) => c.type === 'prerequisite')).toHaveLength(16);
    expect(scheme.criteria.filter((c) => c.type === 'credit')).toHaveLength(33);
    expect(scheme.criteria.every((c) => c.verification === 'official' && c.sources.length > 0)).toBe(true);
    expect(scheme.levels.map((l) => [l.name, l.minPoints])).toEqual([['Certified', 40], ['Silver', 50], ['Gold', 60], ['Platinum', 80]]);
    expect(scheme.levelRequirements.map((q) => q.criterionCodes[0])).toEqual(['EAc1', 'EAc3', 'EAc4', 'MRc2']);
  });
  it('lists BREEAM and DGNB as not available, with no criteria', () => {
    expect(SYSTEMS.filter((s) => !s.available).map((s) => s.key)).toEqual(['breeam', 'dgnb']);
    expect(getScheme('breeam-nc')).toBeNull();
  });
});

describe('scoring', () => {
  it('Scenario G: exclusive pathways count once and never exceed the credit maximum', () => {
    const mrc2 = crit('MRc2');
    const p1 = mrc2.pathways.find((p) => p.name.startsWith('Option 2 Path 1'))!;
    const p2 = mrc2.pathways.find((p) => p.name.startsWith('Option 2 Path 2'))!;
    expect(pathwayPoints([p1.id, p2.id], mrc2.pathways, 6)).toBe(3);
    const eac3 = crit('EAc3');
    expect(pathwayPoints(eac3.pathways.map((p) => p.id), eac3.pathways, eac3.maxPoints)).toBe(10);
    const pts = criterionPoints(eac3, 'EVIDENCE_SUBMITTED', { ...emptyState('EAc3'), selectedPathways: eac3.pathways.map((p) => p.id), declaredPoints: 20 }, null);
    expect(pts.declared).toBe(10);
    expect(pts.potential).toBe(10);
    expect(achievablePoints(mrc2)).toBe(6);
  });
  it('prerequisites never carry points, even when declared', () => {
    const p = criterionPoints(crit('EAp2'), 'EVIDENCE_SUBMITTED', { ...emptyState('EAp2'), declaredPoints: 5 }, 5);
    expect([p.max, p.substantiated, p.potential, p.declared]).toEqual([null, 0, 0, 0]);
  });
  it('Scenario F: Gold point range reached but a prerequisite is missing', () => {
    const results = evaluateScheme(input());
    const t = { ...totals(scheme, results), substantiated: 62 };
    const f = forecast(scheme, results, t, 'gold');
    expect(f.gap).toBe(0);
    expect(f.unresolvedPrerequisites.length).toBeGreaterThan(0);
    expect(f.statements.join(' ')).toMatch(/would not establish certification eligibility/);
    expect(f.statements.join(' ')).toMatch(/not an official LEED certification/);
  });
  it('lists Platinum requirements beyond points', () => {
    const results = evaluateScheme(input());
    const f = forecast(scheme, results, totals(scheme, results), 'platinum');
    expect(f.levelRequirements).toHaveLength(4);
  });
});

describe('evaluation scenarios', () => {
  it('Scenario A: a new project has no substantiated points and shows what is missing', () => {
    const a = assess(input(), 'gold', ctx);
    expect(a.totals.substantiated).toBe(0);
    expect(a.totals.declared).toBe(0);
    expect(a.forecast.unresolvedPrerequisites).toHaveLength(16);
    const mrp2 = a.results.find((r) => r.criterion.code === 'MRp2')!;
    expect(mrp2.status).toBe('MISSING_DATA');
    expect(mrp2.missing.length).toBeGreaterThan(0);
    expect(a.actions.length).toBeGreaterThan(0);
    // potential is bounded by the scheme total
    expect(a.totals.potential).toBeLessThanOrEqual(110);
  });

  it('Scenario B: partial data shows partial GWP and keeps MRp2 unresolved', () => {
    const d = design([line('Armirani beton C25/30', 'IfcSlab', 300, 100), line('Armaturno jeklo B500B', 'IfcSlab', 9000, 1), line('Toplotna izolacija EPS', 'IfcWall', null, 20)]);
    const r = evaluateCriterion(crit('MRp2'), input({ design: d, states: new Map([mrp2Answers(['concrete', 'structural_steel', 'insulation'])]) }));
    expect(r.status).toBe('MISSING_DATA');
    expect(r.evaluator!.facts.totalA1a3Kg).toBe(300 * 100 + 9000);
    const gwp = r.requirements.find((q) => q.id === 'MRp2-gwp')!;
    expect(gwp.outcome).toBe('missing');
    expect(gwp.detail).toMatch(/not counted as zero/);
    expect(r.requirements.find((q) => q.id === 'MRp2-categories')!.detail).toMatch(/Insulation \(0\/1/);
  });

  it('Scenario C: complete data passes the automated checks and names the expert-review items', () => {
    const d = design(completeLines());
    const keys = embodiedHotspots(d.result.lines).slice(0, 3).map((h) => h.key);
    const r = evaluateCriterion(crit('MRp2'), input({ design: d, states: new Map([mrp2Answers(keys)]) }));
    expect(r.requirements.every((q) => q.outcome === 'pass')).toBe(true);
    expect(r.status).toBe('AUTO_CHECK_PASSED');
    expect(r.evaluator!.expertReview.length).toBeGreaterThan(0);
    expect(r.points.max).toBeNull();
  });

  it('Scenario D: a material replacement changes the embodied-carbon criteria only', () => {
    const states = new Map([mrp2Answers(['concrete', 'structural_steel', 'insulation'])]);
    const baseline = design(completeLines(), 9, 'Baseline');
    const before = assess(input({ design: design(completeLines(), 10), baseline, states }), 'gold', ctx);
    const lower = completeLines();
    lower[0] = line('Armirani beton C25/30 nizkoogljični', 'IfcSlab', 180, 100);
    const after = assess(input({ design: design(lower, 11, 'Low-carbon concrete'), baseline, states }), 'gold', ctx);
    const impact = scenarioImpact(before, after);
    expect(impact.gwp.deltaKg).toBeCloseTo(-12000, 6);
    expect(impact.changed.map((c) => c.code).sort()).toEqual(['MRc2', 'MRp2']);
    expect(impact.unchangedCount).toBe(scheme.criteria.length - 2);
    const mrc2 = after.results.find((r) => r.criterion.code === 'MRc2')!;
    expect(mrc2.points.substantiated).toBe(0);
    expect(mrc2.evaluator!.facts.indicativeWblcaPoints).toBeGreaterThanOrEqual(2);
  });

  it('Scenario E: a declaration without evidence is stored but not verified', () => {
    const r = evaluateCriterion(crit('EAc3'), input({ states: new Map([state('EAc3', { declaredPoints: 6, declaredNote: 'Energy model shows compliance' })]) }));
    expect(r.status).toBe('MISSING_DATA');
    expect(r.points.declared).toBe(6);
    expect(r.points.substantiated).toBe(0);
    const withDoc = evaluateCriterion(crit('EAc3'), input({ states: new Map([state('EAc3', { declaredPoints: 6 })]), evidence: [evidence({})] }));
    expect(withDoc.status).toBe('EVIDENCE_SUBMITTED');
    expect(withDoc.points.substantiated).toBe(0);
  });

  it('Scenario H: a criterion unrelated to GWP shows evidence needs and actions, no automated result', () => {
    const a = assess(input({ design: design(completeLines()) }), null, ctx);
    const we = a.results.find((r) => r.criterion.code === 'WEp2')!;
    expect(we.status).toBe('NOT_ASSESSED');
    expect(we.evaluator).toBeNull();
    expect(we.requirements.every((q) => q.mode === 'manual')).toBe(true);
    expect(a.actions.some((x) => x.criterionCode === 'WEp2' && x.type === 'upload_document')).toBe(true);
  });

  it('accepted internal evidence still needs an expert, and only an official decision confirms', () => {
    const docs = crit('SSc6').requirements.map((q, i) => evidence({ id: i, criterionCode: 'SSc6', requirementId: q.id, verification: 'accepted' }));
    expect(evaluateCriterion(crit('SSc6'), input({ evidence: docs })).status).toBe('NEEDS_EXPERT_REVIEW');
    const official = evaluateCriterion(crit('SSc6'), input({ states: new Map([state('SSc6', { officialReference: 'GBCI review 2027-01', officialPoints: 1 })]) }));
    expect(official.status).toBe('OFFICIALLY_CONFIRMED');
    expect(official.points.official).toBe(1);
    expect(official.points.potential).toBe(0);
  });

  it('marking not applicable needs a reason', () => {
    expect(evaluateCriterion(crit('LTc5'), input({ states: new Map([state('LTc5', { notApplicable: true })]) })).status).toBe('NOT_ASSESSED');
    expect(evaluateCriterion(crit('LTc5'), input({ states: new Map([state('LTc5', { notApplicable: true, notApplicableReason: 'No parking' })]) })).status).toBe('NOT_APPLICABLE');
  });

  it('MRc2: same variant as baseline fails; WBLCA bands are indicative only', () => {
    const d = design(completeLines());
    const r = evaluateCriterion(crit('MRc2'), input({ design: d, baseline: d, states: new Map([state('MRc2', { selectedPathways: [crit('MRc2').pathways[0].id] })]) }));
    expect(r.status).toBe('NOT_MET');
    expect([wblcaBand(0), wblcaBand(9.9), wblcaBand(10), wblcaBand(45)]).toEqual([2, 2, 3, 6]);
  });
});

describe('classification', () => {
  it('maps hackathon materials to the LEED MRp2 categories and IFC classes to scope', () => {
    expect(leedMaterialCategory('Armirani beton C25/30')).toBe('concrete');
    expect(leedMaterialCategory('Opečni modularni blok')).toBe('masonry');
    expect(leedMaterialCategory('Križno lepljen les (CLT)')).toBe('wood');
    expect(leedMaterialCategory('Lesena fasadna obloga (macesen)')).toBe('cladding');
    expect(leedMaterialCategory('Lesena vlaknena izolacija')).toBe('insulation');
    expect(leedMaterialCategory('Cementni estrih')).toBeNull();
    expect([scopeOf('IfcFooting'), scopeOf('IfcWindow'), scopeOf('IfcWall'), scopeOf('IfcFurnishingElement'), scopeOf(null)]).toEqual([
      'structure',
      'enclosure',
      'structure_or_enclosure',
      'out_of_scope',
      'unclassified',
    ]);
  });
});
