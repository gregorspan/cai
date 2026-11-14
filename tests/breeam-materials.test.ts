/**
 * BREEAM Materials Intelligence — spec §16 scenarios. All materials and EPDs here are SYNTHETIC.
 */
import { describe, expect, it } from 'vitest';
import { computeVariant, type EngineEpd, type EngineLine, type Stage } from '@/lib/calc/engine';
import { ISSUES, SOURCES, reconcileReference } from '@/lib/certification/breeam/catalog';
import { compareScenarios, evaluateMaterials, timberLines, weightedScore, type BreeamInput, type IssueState } from '@/lib/certification/breeam/evaluate';
import { buildInventory, mat02Research, validityOn, type EpdMeta } from '@/lib/certification/breeam/mat02';
import { breeamReportSheets } from '@/lib/certification/breeam/report';
import { emptyContext, type BreeamContext, type BreeamEvidence } from '@/lib/certification/breeam/types';

const TODAY = '2026-11-14';
let nid = 1;
const epd = (over: Partial<EngineEpd> = {}): EngineEpd => ({
  id: nid++,
  source: 'synthetic',
  externalId: `syn-${nid}`,
  productName: 'SYNTHETIC concrete C30/37',
  manufacturer: 'Synthetic Ltd',
  documentCode: `SYN-${nid}`,
  declaredUnit: 'm3',
  declaredUnitAmount: 1,
  densityKgM3: 2400,
  validUntil: '2030-01-01',
  stages: { 'A1-A3': 250 },
  qualityFlags: [],
  ...over,
});
const line = (materialText: string, elementType: string, e: EngineEpd | null, qty = 10, over: Partial<EngineLine> = {}): EngineLine => {
  const n = nid++;
  return { lineItemId: n, rowIndex: n, description: elementType, materialText, elementType, quantity: qty, unit: 'm3', densityKgM3: 2400, match: e ? { status: 'confirmed', confidence: 1, epd: e } : null, ...over };
};
const design = (lines: EngineLine[], variantId = 10, variantName = 'SYN design') => ({ variantId, variantName, result: computeVariant(lines) });
const meta = (e: EngineEpd, over: Partial<EpdMeta> = {}): [number, EpdMeta] => [e.id!, { id: e.id!, scheme: 'Synthetic Programme', standard: 'EN 15804+A2', publicationDate: '2024-01-01', category: 'concrete', source: 'synthetic', ...over }];

function input(over: Partial<BreeamInput> = {}, ctx: Partial<BreeamContext> = {}): BreeamInput {
  return {
    projectId: 1,
    context: { ...emptyContext(), ...ctx },
    targetRating: null,
    states: new Map(),
    evidence: [],
    design: null,
    baseline: null,
    epdMeta: new Map(),
    variantCount: 0,
    allStages: true,
    today: TODAY,
    ...over,
  };
}
const st = (data: Record<string, unknown>, over: Partial<IssueState> = {}): IssueState => ({ notApplicable: false, notApplicableReason: null, expertReviewRequested: false, data, ...over });
const issue = (o: ReturnType<typeof evaluateMaterials>, code: string) => o.issues.find((i) => i.issueCode === code)!;
const check = (o: ReturnType<typeof evaluateMaterials>, code: string, id: string) => issue(o, code).checks.find((c) => c.id === id)!;
const allStages = (a1a3: number): Partial<Record<Stage, number>> => ({ 'A1-A3': a1a3, A4: 5, A5: 3, B1: 0, B2: 1, B3: 0, B4: 2, B5: 0, C1: 1, C2: 1, C3: 2, C4: 1, D: -10 });

describe('catalog and provenance', () => {
  it('lists the five Materials issues with codes and names', () => {
    expect(ISSUES.map((i) => `${i.code} ${i.name}`)).toEqual([
      'Mat 01 Building life cycle assessment',
      'Mat 02 Environmental product declarations',
      'Mat 03 Responsible sourcing of construction products',
      'Mat 04 Durability and resilience',
      'Mat 05 Material efficiency',
    ]);
  });
  it('carries provenance on every reference value and never claims v7.1 verification or production scoring', () => {
    for (const i of ISSUES) {
      for (const r of [...i.reference.map((x) => x.provenance), ...i.provenance, ...i.evidence.map((e) => e.provenance)]) {
        expect(r.sourceStatus).not.toBe('VERIFIED_FOR_V7_1');
        expect(r.productionScoringEnabled).toBe(false);
        expect(r.targetVersion).toBe('7.1');
      }
    }
    expect(SOURCES.S4.status).toBe('THIRD_PARTY_UNVERIFIED');
    expect(SOURCES.S3.status).toBe('OFFICIAL_PRE_RELEASE_REFERENCE');
  });
  it('marks a rule as conflicting when two sources disagree; scoring stays disabled', () => {
    const r = reconcileReference([
      { key: 'mat01-max', value: 7, sourceId: 'S3' },
      { key: 'mat01-max', value: 6, sourceId: 'S4' },
      { key: 'mat02-max', value: 1, sourceId: 'S3' },
    ]);
    expect(r.find((x) => x.key === 'mat01-max')!.status).toBe('UNVERIFIED_OR_CONFLICTING');
    expect(r.find((x) => x.key === 'mat02-max')!.status).toBe('OFFICIAL_PRE_RELEASE_REFERENCE');
    expect(r.every((x) => x.scoringEnabled === false)).toBe(true);
  });
});

describe('§16 scenarios', () => {
  it('new project with no materials/EPDs: every issue needs data, no credits', () => {
    const o = evaluateMaterials(input());
    for (const i of o.issues) {
      expect(i.dataReadiness).toBe('MISSING_DATA');
      expect(i.evidenceReadiness).toBe('MISSING_DATA');
      expect(i.officialCreditAward).toBeNull();
      expect(i.officialWeightedScore).toBeNull();
      expect(i.ruleStatus).toBe('RULE_NOT_VERIFIED');
    }
  });

  it('partial A1–A3 data: Mat 01 is partial, not a full LCA', () => {
    const d = design([line('SYN concrete', 'IfcSlab', epd()), line('SYN unknown', 'IfcWall', null)]);
    const o = evaluateMaterials(input({ design: d, variantCount: 1 }));
    expect(check(o, 'Mat 01', 'modules').outcome).toBe('partial');
    expect(issue(o, 'Mat 01').dataReadiness).toBe('PARTIAL_DATA');
    expect(check(o, 'Mat 01', 'scope').outcome).toBe('partial');
  });

  it('missing GIA blocks normalisation; the project GFA is not used', () => {
    const d = { variantId: 10, variantName: 'x', result: computeVariant([line('SYN concrete', 'IfcSlab', epd())], { gfaM2: 1000 }) };
    const o = evaluateMaterials(input({ design: d }));
    const t = issue(o, 'Mat 01').facts.totals as { perGiaAToC: number | null; normalisationBlocked: string | null };
    expect(t.perGiaAToC).toBeNull();
    expect(t.normalisationBlocked).toMatch(/GIA/);
    expect(check(o, 'Mat 01', 'gia').outcome).toBe('missing');
    const ok = evaluateMaterials(input({ design: d }, { giaM2: 500, giaSource: 'SYN area schedule' }));
    expect((issue(ok, 'Mat 01').facts.totals as { perGiaA1a3: number }).perGiaA1a3).toBeCloseTo(d.result.totals['A1-A3'] / 500);
  });

  it('missing A4/A5/B/C: coverage matrix shows the gaps and an action', () => {
    const o = evaluateMaterials(input({ design: design([line('SYN concrete', 'IfcSlab', epd())]) }));
    const cov = issue(o, 'Mat 01').facts.coverage as { modules: { key: string; state: string }[] };
    expect(cov.modules.find((m) => m.key === 'A1-A3')!.state).toBe('full');
    for (const k of ['A4', 'A5', 'B1-B5', 'C1-C4']) expect(cov.modules.find((m) => m.key === k)!.state).toBe('none');
    expect(issue(o, 'Mat 01').actions.some((a) => a.key === 'mat01:modules')).toBe(true);
  });

  it('full module data and confirmed scope makes the module check available; D stays separate', () => {
    const e = epd({ stages: allStages(200) });
    const d = design([line('SYN concrete', 'IfcSlab', e)]);
    const o = evaluateMaterials(input({ design: d, states: new Map([['Mat 01', st({ scopeConfirmed: true })]]) }));
    expect(check(o, 'Mat 01', 'modules').outcome).toBe('available');
    expect(check(o, 'Mat 01', 'scope').outcome).toBe('available');
    const t = issue(o, 'Mat 01').facts.totals as { aToCKg: number; dKg: number };
    expect(t.aToCKg).toBe(d.result.totals['A-C_declared']);
    expect(t.dKg).toBeLessThan(0);
    expect(t.aToCKg).toBeGreaterThan(d.result.totals['A1-A3']); // D not subtracted
  });

  it('incomplete IFC (excluded lines) is not treated as whole-building scope, even if the team ticked scope', () => {
    const d = design([line('SYN concrete', 'IfcSlab', epd()), line('SYN ???', 'IfcBeam', null)]);
    const o = evaluateMaterials(input({ design: d, states: new Map([['Mat 01', st({ scopeConfirmed: true })]]) }));
    expect(check(o, 'Mat 01', 'scope').outcome).toBe('partial');
  });

  it('EPD in kg, quantity in m³, no verified density: conversion blocked', () => {
    const e = epd({ declaredUnit: 'kg', densityKgM3: null, stages: { 'A1-A3': 0.1 } });
    const d = design([line('SYN insulation', 'IfcCovering', e, 5, { densityKgM3: null })]);
    expect(d.result.lines[0].conversion.ok).toBe(false);
    const o = evaluateMaterials(input({ design: d }));
    expect(check(o, 'Mat 01', 'conversions').outcome).toBe('partial');
  });

  it('A1–A3 is one aggregated module, never added to separate A1/A2/A3', () => {
    const d = design([line('SYN concrete', 'IfcSlab', epd({ stages: { 'A1-A3': 100 } }), 2)]);
    expect(d.result.totals['A1-A3']).toBeCloseTo(200);
    const o = evaluateMaterials(input({ design: d }));
    expect(check(o, 'Mat 01', 'double-count').outcome).toBe('available');
  });

  it('what-if with different modules or unconfirmed function is flagged non-comparable', () => {
    const a = design([line('SYN concrete', 'IfcSlab', epd({ stages: allStages(250) }))], 1, 'SYN A');
    const b = design([line('SYN timber', 'IfcSlab', epd({ stages: { 'A1-A3': 80 } }))], 2, 'SYN B');
    const c = compareScenarios(a, b, false);
    expect(c.comparable).toBe(false);
    expect(c.issues.join(' ')).toMatch(/Functional equivalence/);
    expect(c.issues.join(' ')).toMatch(/different life-cycle modules/);
  });

  it('Mat 02 single valid product-specific EPD: linked, no automatic credit', () => {
    const e = epd();
    const d = design([line('SYN concrete', 'IfcSlab', e), line('SYN concrete', 'IfcWall', e)]);
    const o = evaluateMaterials(
      input({ design: d, epdMeta: new Map([meta(e)]), states: new Map([['Mat 02', st({ classifications: { [e.id!]: { kind: 'product_specific', category: 'concrete', reviewed: true } } })]]) }, { specificationDate: '2026-06-01' })
    );
    const m = issue(o, 'Mat 02');
    const inv = m.facts.inventory as { products: { lines: unknown[]; problems: string[] }[] };
    expect(inv.products).toHaveLength(1);
    expect(inv.products[0].lines).toHaveLength(2); // one product, counted once
    expect(inv.products[0].problems).toEqual([]);
    expect(m.officialCreditAward).toBeNull();
    expect(m.indicatedReferencePoints).toBeNull(); // research mode off
  });

  it('Mat 02 expired at specification and duplicate EPD numbers are flagged', () => {
    const e1 = epd({ validUntil: '2025-12-31', documentCode: 'SYN-DUP' });
    const e2 = epd({ documentCode: 'SYN-DUP', productName: 'SYN other' });
    const inv = buildInventory(design([line('a', 'IfcSlab', e1), line('b', 'IfcWall', e2)]).result, new Map([meta(e1), meta(e2)]), {}, '2026-03-01', TODAY);
    expect(inv.duplicates).toHaveLength(1);
    const p1 = inv.products.find((p) => p.epdId === e1.id)!;
    expect(p1.validityAtSpecification).toBe('expired');
    expect(p1.problems.join(' ')).toMatch(/Expired at the specification date/);
    expect(p1.problems.join(' ')).toMatch(/duplicate/);
    expect(validityOn('2026-04-01', '2026-03-01')).toBe('valid');
    expect(validityOn(null, '2026-03-01')).toBe('unknown');
  });

  it('Mat 02 research calculator: weights, category cap, exclusions; historical label; never a credit', () => {
    const conc = Array.from({ length: 4 }, (_, i) => epd({ productName: `SYN concrete ${i}` }));
    const steel = epd({ productName: 'SYN steel' });
    const unreviewed = epd({ productName: 'SYN glass' });
    const expired = epd({ productName: 'SYN brick', validUntil: '2020-01-01' });
    const all = [...conc, steel, unreviewed, expired];
    const classes: Record<string, unknown> = Object.fromEntries(conc.map((e) => [e.id!, { kind: 'product_specific', category: 'Concrete', reviewed: true }]));
    classes[steel.id!] = { kind: 'generic', category: 'steel', reviewed: true };
    classes[unreviewed.id!] = { kind: 'product_specific', category: 'glass', reviewed: false };
    classes[expired.id!] = { kind: 'product_specific', category: 'masonry', reviewed: true };
    const d = design(all.map((e) => line(e.productName, 'IfcWall', e)));
    const o = evaluateMaterials(input({ design: d, epdMeta: new Map(all.map((e) => meta(e))), states: new Map([['Mat 02', st({ classifications: classes })]]) }, { specificationDate: '2026-06-01', researchMode: true }));
    const r = mat02Research(issue(o, 'Mat 02').facts.inventory as never);
    expect(r.perCategory.find((c) => c.category === 'concrete')).toEqual({ category: 'concrete', raw: 6, capped: 4 });
    expect(r.indicativeReferencePoints).toBe(4.5);
    expect(r.perProduct.find((x) => x.productName === 'SYN glass')!.eligible).toBe(false);
    expect(r.perProduct.find((x) => x.productName === 'SYN brick')!.reasons).toContain('expired at specification');
    expect(r.thresholdReached).toBe(false);
    expect(r.caveat).toMatch(/historical v7/);
    expect(issue(o, 'Mat 02').indicatedReferencePoints).toBe(4.5);
    expect(issue(o, 'Mat 02').officialCreditAward).toBeNull();
    expect(o.weightedScore.available).toBe(false);
  });

  it('Mat 03 timber without legality proof: missing, high attention, not passed', () => {
    const d = design([line('SYN CLT panel', 'IfcSlab', epd({ productName: 'SYN CLT' }))]);
    expect(timberLines(d.result)).toHaveLength(1);
    const o = evaluateMaterials(input({ design: d }));
    expect(check(o, 'Mat 03', 'timber').outcome).toBe('missing');
    expect(issue(o, 'Mat 03').facts.timberAttention).toBe('high');
    expect(o.issues.flatMap((i) => i.checks).filter((c) => c.id === 'timber' && c.outcome === 'available')).toHaveLength(0);
  });

  it('Mat 03 no timber found but scope incomplete: prerequisite not satisfied', () => {
    const d = design([line('SYN concrete', 'IfcSlab', epd()), line('SYN ???', 'IfcBeam', null)]);
    const o = evaluateMaterials(input({ design: d }));
    const c = check(o, 'Mat 03', 'timber');
    expect(c.outcome).toBe('missing');
    expect(c.detail).toMatch(/incomplete/);
    const o2 = evaluateMaterials(input({ design: d, states: new Map([['Mat 03', st({ timberPresent: 'no', noTimberScopeConfirmed: true })]]) }));
    expect(check(o2, 'Mat 03', 'timber').outcome).toBe('review'); // still needs an assessor, never 'available'
  });

  it('Mat 03 certificate claimed without a document is a declaration only', () => {
    const o = evaluateMaterials(input({ states: new Map([['Mat 03', st({ certificates: [{ product: 'SYN steel', scheme: 'SYN scheme', reference: 'X1' }] })]]) }));
    expect((issue(o, 'Mat 03').facts.certificates as { status: string }[])[0].status).toBe('user declaration only');
    expect(check(o, 'Mat 03', 'certificates').outcome).toBe('partial');
  });

  it('Mat 04 uploaded protective design drawing: evidence submitted, no credit', () => {
    const ev: BreeamEvidence = { id: 1, issueCode: 'Mat 04', slotId: 'protection-details', evidenceType: 'document', filename: 'SYN-detail.pdf', verification: 'submitted', declaration: null, sha256: 'x', createdAt: TODAY };
    const o = evaluateMaterials(input({ evidence: [ev], states: new Map([['Mat 04', st({ zones: [{ zone: 'SYN loading bay', risk: 'vehicles', protection: 'bollards' }] })]]) }));
    const m = issue(o, 'Mat 04');
    expect(m.evidenceReadiness).toBe('PARTIAL_DATA');
    expect(m.evidenceCounts.needsReview).toBe(1);
    expect(m.officialCreditAward).toBeNull();
    expect(m.dataReadiness).not.toBe('ADVISORY_CHECK_PASSED'); // reviewer decision still missing
  });

  it('Mat 05 lower mass without phase evidence stays partial', () => {
    const base = design([line('SYN concrete', 'IfcSlab', epd(), 20)], 1, 'SYN heavy');
    const lean = design([line('SYN concrete', 'IfcSlab', epd(), 12)], 2, 'SYN lean');
    const o = evaluateMaterials(input({ design: lean, baseline: base, states: new Map([['Mat 05', st({ functionalEquivalenceConfirmed: true })]]) }));
    const m = issue(o, 'Mat 05');
    const cmp = m.facts.comparison as { deltaMassKg: number; comparable: boolean };
    expect(cmp.deltaMassKg).toBeLessThan(0);
    expect(cmp.comparable).toBe(true);
    expect(m.dataReadiness).toBe('PARTIAL_DATA');
    expect(m.facts.note).toMatch(/phase evidence is incomplete/);
  });

  it('Mat 05 structural change without engineer approval requires review', () => {
    const o = evaluateMaterials(input({ states: new Map([['Mat 05', st({ structuralChange: true })]]) }));
    expect(check(o, 'Mat 05', 'engineer').outcome).toBe('failed');
    expect(issue(o, 'Mat 05').actions.some((a) => a.owner === 'structural engineer')).toBe(true);
  });

  it('weighted score for Slovenia with example French weights is blocked', () => {
    const r = weightedScore({ country: 'Slovenia', assessmentType: 'NC' }, { country: 'France', assessmentType: 'NC', weights: { Materials: 0.135 }, sourceStatus: 'OFFICIAL_PRE_RELEASE_REFERENCE', productionScoringEnabled: false });
    expect(r.available).toBe(false);
    expect('reasons' in r && r.reasons.join(' ')).toMatch(/France, not Slovenia/);
  });

  it('target Excellent shows an aspiration and open items, not a forecast', () => {
    const o = evaluateMaterials(input({ targetRating: 'EXCELLENT' }));
    expect(o.targetStatement[0]).toMatch(/aspiration only/);
    expect(o.targetStatement.join(' ')).toMatch(/not verified for v7.1/);
    expect(JSON.stringify(o)).not.toMatch(/likely|forecast(ed)? rating:/i);
  });

  it('post-construction requires as-built evidence and installation confirmation', () => {
    const e = epd();
    const d = design([line('SYN concrete', 'IfcSlab', e)]);
    const o = evaluateMaterials(input({ design: d, epdMeta: new Map([meta(e)]) }, { stage: 'POST_CONSTRUCTION' }));
    const slots = issue(o, 'Mat 01').facts.evidenceSlots as { id: string }[];
    expect(slots.map((s) => s.id)).toContain('as-built-lca');
    expect(slots.map((s) => s.id)).not.toContain('option-appraisal');
    expect(check(o, 'Mat 02', 'installed').outcome).toBe('missing');
  });

  it('all evidence accepted and data present: high readiness allowed, official credits stay null', () => {
    const slots = ISSUES.find((i) => i.code === 'Mat 04')!.evidence.filter((s) => s.stages?.includes('TECHNICAL_DESIGN'));
    const ev = slots.map((s, i): BreeamEvidence => ({ id: i + 1, issueCode: 'Mat 04', slotId: s.id, evidenceType: 'document', filename: `${s.id}.pdf`, verification: 'accepted', declaration: null, sha256: String(i), createdAt: TODAY }));
    const o = evaluateMaterials(
      input({ evidence: ev, states: new Map([['Mat 04', st({ zones: [{ zone: 'z', risk: 'r', protection: 'p' }], reviewerDecision: 'ok', qualifiedReviewer: 'SYN reviewer' })]]) }, { stage: 'TECHNICAL_DESIGN' })
    );
    const m = issue(o, 'Mat 04');
    expect(m.evidenceReadiness).toBe('ASSESSED_BY_QUALIFIED_REVIEWER');
    expect(m.officialCreditAward).toBeNull();
    expect(m.ruleStatus).toBe('RULE_NOT_VERIFIED');
  });

  it('not applicable needs a reason', () => {
    const o = evaluateMaterials(input({ states: new Map([['Mat 04', st({}, { notApplicable: true, notApplicableReason: 'SYN shell only' })], ['Mat 05', st({}, { notApplicable: true })]]) }));
    expect(issue(o, 'Mat 04').dataReadiness).toBe('NOT_APPLICABLE');
    expect(issue(o, 'Mat 05').dataReadiness).not.toBe('NOT_APPLICABLE');
  });

  it('report separates project data, reference values and sources; no credit totals', () => {
    const o = evaluateMaterials(input({ design: design([line('SYN concrete', 'IfcSlab', epd())]) }));
    const s = breeamReportSheets({ generatedAt: TODAY, project: { name: 'SYN' }, isDemo: true, overview: o });
    expect(Object.keys(s)).toEqual(['Summary', 'Checks', 'Actions', 'Mat 02 EPDs', 'Reference (research)', 'Sources']);
    expect(s.Summary.find((r) => r[0] === 'Official credits awarded')![1]).toMatch(/none/);
    expect(s['Reference (research)'][0][0]).toMatch(/not v7.1 credits, not summed/);
  });
});
