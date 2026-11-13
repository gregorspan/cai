import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { computeVariant, STAGES, type EngineEpd, type EngineLine } from '@/lib/calc/engine';
import { aggregateByStorey, elementsByLine, type StoreyElement } from '@/lib/calc/storeys';
import { runMonteCarlo } from '@/lib/calc/montecarlo';
import { DEFAULT_UNCERTAINTY } from '@/lib/calc/uncertainty';
import { buildReport, elementTier, REPORT_MODULES, type ReportInput } from '@/lib/report/model';
import { findLimitTemplate, LIMIT_TEMPLATES, type LimitTemplate } from '@/lib/report/limits';
import { renderReportXlsx, REPORT_SHEETS } from '@/lib/report/xlsx';
import { renderReportPdf } from '@/lib/report/pdf';
import { reportFilename } from '@/lib/report/filename';
import { buildReceiptPayload } from '@/lib/receipt/receipt';
import { payloadMatchesHash, signPayload } from '@/lib/receipt/canonical';

/** Cross-laminated timber with a full GWP split: −721 biogenic uptake in A1–A3, released in C4. */
const clt: EngineEpd = {
  id: 1,
  source: 'quarry',
  externalId: 'clt:1',
  productName: 'CLT panel',
  manufacturer: 'Lesna d.o.o.',
  documentCode: 'EPD-CLT-001',
  declaredUnit: 'm3',
  declaredUnitAmount: 1,
  densityKgM3: 470,
  validUntil: '2030-01-01',
  stages: { 'A1-A3': -600, A4: 10, C3: 5, C4: 723, D: -50 },
  split: {
    'A1-A3': { fossil: 120, biogenic: -721, luluc: 1 },
    A4: { fossil: 10, biogenic: 0, luluc: 0 },
    C3: { fossil: 5, biogenic: 0, luluc: 0 },
    C4: { fossil: 2, biogenic: 721, luluc: 0 },
    D: { fossil: -50, biogenic: 0, luluc: 0 },
  },
};

/** Concrete, EN 15804+A1 (no split), expired, declares A1–A3, A4, B1, C3, D. */
const concrete: EngineEpd = {
  id: 2,
  source: 'quarry',
  externalId: 'concrete:1',
  productName: 'Beton C25/30',
  documentCode: 'EPD-BET-002',
  declaredUnit: 'm3',
  declaredUnitAmount: 1,
  densityKgM3: 2400,
  validUntil: '2020-06-30',
  stages: { 'A1-A3': 241, A4: 8, B1: -2, C3: 3, D: -12 },
  qualityFlags: ['en15804_a1'],
};

/** Steel window per piece (no density); no validity date. */
const windowEpd: EngineEpd = {
  id: 3,
  source: 'pdf',
  externalId: 'win:1',
  productName: 'PVC window',
  declaredUnit: 'kg',
  declaredUnitAmount: 1,
  densityKgM3: null,
  stages: { 'A1-A3': 3.5, C4: 0.4 },
};

const line = (id: number, epd: EngineEpd | null, quantity: number, elementType: string, unit: EngineLine['unit'] = 'm3'): EngineLine => ({
  lineItemId: id,
  rowIndex: id,
  description: `row ${id}`,
  materialText: epd?.productName ?? 'unknown material',
  elementType,
  quantity,
  unit,
  match: epd ? { status: 'confirmed', confidence: 1, epd } : { status: 'no_match', confidence: 0, epd: null },
});

const LINES: EngineLine[] = [
  line(1, concrete, 40, 'IfcFooting'),
  line(2, concrete, 25.5, 'IfcSlab'),
  line(3, clt, 30, 'IfcWall'),
  line(4, windowEpd, 800, 'IfcWindow', 'kg'),
  line(5, clt, 2, 'IfcBuildingElementProxy'),
  line(6, null, 10, 'IfcWall'),
];

const ELEMENTS: StoreyElement[] = [
  { globalId: 'g1', lineItemId: 1, storeyName: 'Pritličje', storeyElevation: 0, volumeM3: 40, areaM2: null },
  { globalId: 'g2a', lineItemId: 2, storeyName: 'Pritličje', storeyElevation: 0, volumeM3: 10, areaM2: null },
  { globalId: 'g2b', lineItemId: 2, storeyName: '1. nadstropje', storeyElevation: 3.2, volumeM3: 15.5, areaM2: null },
  { globalId: 'g3', lineItemId: 3, storeyName: '1. nadstropje', storeyElevation: 3.2, volumeM3: 30, areaM2: null },
  { globalId: 'g4', lineItemId: 4, storeyName: 'Pritličje', storeyElevation: 0, volumeM3: null, areaM2: 12 },
];

function input(overrides: Partial<ReportInput> = {}): ReportInput {
  const result = computeVariant(LINES, { gfaM2: 250 });
  const storeys = aggregateByStorey(
    result.lines,
    elementsByLine(LINES.map((l) => ({ id: l.lineItemId, ifcGlobalId: null })), ELEMENTS),
    result.byStageGroup
  );
  const mc = runMonteCarlo([{ key: 'v', lines: LINES }], { runs: 300, settings: DEFAULT_UNCERTAINTY });
  return {
    generatedAt: '2026-11-13T10:00:00.000Z',
    project: { name: 'Stavba M (Ljubljana – Šiška, č/ć/đ)', buildingType: 'residential', gfaM2: 250 },
    variant: { name: 'C_les', boqFilename: 'popis.xlsx', ifcFilename: 'model.ifc', modelVersion: 2 },
    result,
    epdDetails: {
      1: { scheme: 'IBU', standard: 'EN 15804+A2', publicationDate: '2025-01-01' },
      2: { scheme: 'ZAG', standard: 'EN 15804+A1', publicationDate: '2015-06-30' },
    },
    storeys,
    uncertainty: { runs: mc.runs, seed: mc.seed, settings: mc.settings, result: mc.variants[0] },
    receipt: { id: 17, sha256: 'a'.repeat(64), signed: true, generatedAt: '2026-11-13T09:59:00.000Z' },
    ...overrides,
  };
}

describe('report model (EN 15978 / Level(s) 1.2)', () => {
  const inp = input();
  const r = buildReport(inp);
  const res = inp.result;

  it('reports one module per EN 15978 group, with stage values from the engine', () => {
    expect(r.results.modules.map((m) => m.key)).toEqual(['A1-A3', 'A4-A5', 'B', 'C', 'D']);
    const mod = Object.fromEntries(r.results.modules.map((m) => [m.key, m]));
    expect(mod['A1-A3'].kgCo2e).toBe(res.byStage['A1-A3']);
    expect(mod['A4-A5'].kgCo2e).toBeCloseTo(res.byStage.A4 + res.byStage.A5, 9);
    expect(mod.B.kgCo2e).toBeCloseTo(res.byStage.B1, 9);
    expect(mod.C.kgCo2e).toBeCloseTo(res.byStage.C3 + res.byStage.C4, 9);
    expect(mod.D.kgCo2e).toBe(res.totals.D);
    // hand check: A1–A3 = 65.5 m³ concrete × 241 + 32 m³ CLT × −600 + 800 kg × 3.5
    expect(mod['A1-A3'].kgCo2e).toBeCloseTo(65.5 * 241 - 32 * 600 + 800 * 3.5, 6);
    for (const m of r.results.modules) {
      expect(m.kgCo2e).toBeCloseTo(m.stages.reduce((a, s) => a + s.kgCo2e, 0), 9);
    }
  });

  it('excludes D from the total; the A–C modules sum to it', () => {
    const inTotal = r.results.modules.filter((m) => m.inTotal);
    expect(inTotal.map((m) => m.key)).not.toContain('D');
    expect(r.results.total).toBe(res.totals['A-C_declared']);
    expect(inTotal.reduce((a, m) => a + m.kgCo2e, 0)).toBeCloseTo(r.results.total, 6);
    const d = r.results.modules.find((m) => m.key === 'D')!;
    expect(d.kgCo2e).toBeLessThan(0);
    expect(d.shareOfTotal).toBeNull();
    expect(r.results.total).not.toBeCloseTo(r.results.total + d.kgCo2e, 0);
    expect(inTotal.reduce((a, m) => a + (m.shareOfTotal ?? 0), 0)).toBeCloseTo(1, 9);
  });

  it('gives per-m² values from the gross floor area, and none without it', () => {
    expect(r.results.totalPerM2).toBeCloseTo(r.results.total / 250, 9);
    expect(r.results.dPerM2).toBeCloseTo(r.results.d / 250, 9);
    for (const m of r.results.modules) expect(m.perM2).toBeCloseTo(m.kgCo2e / 250, 9);
    const noGfa = buildReport(input({ project: { name: 'x', buildingType: null, gfaM2: null } }));
    expect(noGfa.results.totalPerM2).toBeNull();
    expect(noGfa.results.modules.every((m) => m.perM2 === null)).toBe(true);
    expect(noGfa.uncertainty!.total.perM2).toBeNull();
  });

  it('per-storey rows sum to the A–C total, per module', () => {
    const s = r.storeys!;
    expect(s.rows.map((x) => x.name)).toEqual(['Pritličje', '1. nadstropje', 'Not linked to model']);
    expect(s.total).toBeCloseTo(r.results.total, 6);
    for (const m of REPORT_MODULES.filter((x) => x.key !== 'D')) {
      const sumStoreys = s.rows.reduce((a, x) => a + x.modules[m.key as Exclude<typeof m.key, 'D'>], 0);
      expect(sumStoreys).toBeCloseTo(r.results.modules.find((x) => x.key === m.key)!.kgCo2e, 6);
    }
    // slab line 2 is split 10 : 15.5 by element volume
    const ground = s.rows[0];
    expect(ground.modules['A1-A3']).toBeCloseTo(40 * 241 + 25.5 * 241 * (10 / 25.5) + 800 * 3.5, 6);
    expect(buildReport(input({ storeys: null })).storeys).toBeNull();
    expect(buildReport(input({ storeys: [] })).storeys).toBeNull();
  });

  it('lists every EPD behind a counted line once, with scheme, number and validity', () => {
    const ds = r.dataSources;
    expect(ds.map((d) => d.productName).sort()).toEqual(['Beton C25/30', 'CLT panel', 'PVC window']);
    const byName = Object.fromEntries(ds.map((d) => [d.productName, d]));
    expect(byName['CLT panel']).toMatchObject({ scheme: 'IBU', number: 'EPD-CLT-001', standard: 'EN 15804+A2', validity: 'valid', usedBy: 2, manufacturer: 'Lesna d.o.o.' });
    expect(byName['Beton C25/30']).toMatchObject({ scheme: 'ZAG', number: 'EPD-BET-002', validity: 'expired', usedBy: 2 });
    expect(byName['Beton C25/30'].qualityFlags).toContain('expired');
    expect(byName['PVC window']).toMatchObject({ scheme: null, number: null, validity: 'unknown', usedBy: 1 });
    expect(ds.reduce((a, d) => a + d.aToC, 0)).toBeCloseTo(r.results.total, 6);
  });

  it('describes the system boundary per stage, and the excluded lines', () => {
    const st = Object.fromEntries(r.systemBoundary.stages.map((s) => [s.stage, s]));
    expect(r.systemBoundary.stages.map((s) => s.stage)).toEqual([...STAGES]);
    expect(st['A1-A3']).toMatchObject({ declaredBy: 5, coverage: 'all_lines', inTotal: true });
    expect(st.B1).toMatchObject({ declaredBy: 2, coverage: 'some_lines' });
    expect(st.B6).toMatchObject({ declaredBy: 0, coverage: 'not_declared' });
    expect(st.D.inTotal).toBe(false);
    expect(r.systemBoundary.modulesReported).toEqual(['A1-A3', 'A4-A5', 'B', 'C', 'D']);
    expect(r.excluded).toEqual([{ rowIndex: 6, description: 'row 6', material: 'unknown material', reason: 'no EPD found' }]);
    expect(r.elements).toMatchObject({ linesCounted: 5, linesTotal: 6 });
  });

  it('groups elements into Tier 1 core structure and Tier 2 shell / technical systems', () => {
    expect(elementTier('IfcWall')).toBe('tier1_core');
    expect(elementTier('IFCSLAB')).toBe('tier1_core');
    expect(elementTier('IfcBeamType')).toBe('tier1_core');
    expect(elementTier('IfcWindow')).toBe('tier2_shell');
    expect(elementTier('IfcFlowSegment')).toBe('tier2_technical');
    expect(elementTier('IfcDuctSegment')).toBe('tier2_technical');
    expect(elementTier('IfcBuildingElementProxy')).toBe('unclassified');
    expect(elementTier(null)).toBe('unclassified');
    const g = Object.fromEntries(r.elements.groups.map((x) => [x.tier, x]));
    expect(g.tier1_core.lines).toBe(3);
    expect(g.tier1_core.elementTypes.map((e) => e.elementType).sort()).toEqual(['IfcFooting', 'IfcSlab', 'IfcWall']);
    expect(g.tier2_shell.lines).toBe(1);
    expect(g.tier2_technical.lines).toBe(0);
    expect(g.unclassified.lines).toBe(1);
    expect(r.elements.groups.reduce((a, x) => a + x.aToC, 0)).toBeCloseTo(r.results.total, 6);
  });

  it('carries the biogenic note (N1): uptake, release, and the total without biogenic carbon', () => {
    expect(r.biogenic.uptakeA1A3).toBeCloseTo(32 * -721, 6);
    expect(r.biogenic.releaseC3C4).toBeCloseTo(32 * 721, 6);
    expect(r.biogenic.net).toBeCloseTo(0, 6);
    const excl = computeVariant(LINES, { gfaM2: 250, includeBiogenic: false });
    expect(r.biogenic.totalExcludingBiogenic).toBeCloseTo(excl.totals['A-C_declared'], 6);
    expect(r.biogenic.linesWithoutSplit).toBe(3);
    expect(r.biogenic.note).toMatch(/3 of 5 counted lines have no usable GWP split/);
    expect(() => buildReport(input({ result: excl }))).toThrow(/GWP-total/);
  });

  it('carries the uncertainty range (N2) around the calculated total', () => {
    const u = r.uncertainty!;
    expect(u.total.deterministic).toBe(r.results.total);
    expect(u.total.p5).toBeLessThan(u.total.p95);
    expect(u.total.perM2!.p95).toBeCloseTo(u.total.p95 / 250, 9);
    expect(u.modules.map((m) => m.key)).toEqual(['A1-A3', 'A4-A5', 'B', 'C', 'D']);
    expect(buildReport(input({ uncertainty: null })).uncertainty).toBeNull();
  });

  it('carries the receipt hash and has no limit check until a national template exists', () => {
    expect(r.receipt).toEqual(inp.receipt);
    expect(r.limitCheck).toBeNull();
    expect(LIMIT_TEMPLATES).toHaveLength(0);
    expect(findLimitTemplate('SI')).toBeNull();
    const fake: LimitTemplate = {
      id: 'test',
      country: 'XX',
      label: 'Test limit',
      source: 'test',
      check: (m) => ({ templateId: 'test', label: 'Test limit', source: 'test', value: m.results.totalPerM2, limit: 1e9, unit: 'kg CO2e/m²', pass: true, notes: [] }),
    };
    expect(buildReport(input({ limitTemplate: fake })).limitCheck).toMatchObject({ pass: true, value: r.results.totalPerM2 });
  });

  it('is deterministic and keeps full precision', () => {
    expect(buildReport(input())).toEqual(r);
    expect(r.results.a1a3).toBe(res.totals['A1-A3']);
  });
});

describe('XLSX export', () => {
  const r = buildReport(input());
  const wb = XLSX.read(renderReportXlsx(r), { type: 'buffer' });
  const rows = (name: string) => XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: null });
  const find = (name: string, label: string) => rows(name).find((x) => x[0] === label)!;

  it('has one sheet per report section', () => {
    expect(wb.SheetNames).toEqual([...REPORT_SHEETS]);
  });

  it('re-reads with the same unrounded values', () => {
    expect(find('Summary', 'Project')[1]).toBe(r.project.name);
    expect(find('Summary', 'Total A1–C4 (declared stages, D excluded)').slice(1, 3)).toEqual([r.results.total, r.results.totalPerM2]);
    expect(find('Summary', 'Module D (reported separately)')[1]).toBe(r.results.d);
    expect(find('Summary', 'Receipt SHA-256')[1]).toBe(r.receipt!.sha256);
    expect(find('Summary', 'Uptake A1–A3')[1]).toBe(r.biogenic.uptakeA1A3);
    for (const m of r.results.modules) {
      const row = find('Results by module', m.label);
      expect(row[2]).toBe(m.kgCo2e);
      expect(row[3]).toBe(m.perM2);
      expect(row[6]).toBe(m.inTotal);
    }
    const storeyRows = rows('Storeys').slice(1, 1 + r.storeys!.rows.length);
    expect(storeyRows.map((x) => x[7])).toEqual(r.storeys!.rows.map((s) => s.total));
    const src = rows('Data sources');
    expect(src.slice(1).map((x) => x[3])).toEqual(r.dataSources.map((d) => d.number));
    expect(src.slice(1).map((x) => x[7])).toEqual(r.dataSources.map((d) => d.validity));
    const lines = rows('Lines').slice(1);
    expect(lines).toHaveLength(r.lines.length);
    expect(lines.reduce((a, x) => a + (x[x.length - 1] as number), 0)).toBeCloseTo(r.results.total, 6);
    expect(find('Uncertainty', 'Total A1–C4').slice(1, 6)).toEqual([r.uncertainty!.total.deterministic, r.uncertainty!.total.median, r.uncertainty!.total.mean, r.uncertainty!.total.p5, r.uncertainty!.total.p95]);
    expect(rows('Excluded')[1]).toEqual([6, 'row 6', 'unknown material', 'no EPD found']);
  });
});

describe('PDF export', () => {
  it('renders a non-empty PDF', async () => {
    const buf = await renderReportPdf(buildReport(input()));
    expect(buf.length).toBeGreaterThan(5000);
    expect(buf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(buf.subarray(-8).toString('latin1')).toContain('%%EOF');
  });

  it('renders without storeys, uncertainty, receipt or floor area', async () => {
    const buf = await renderReportPdf(buildReport(input({ storeys: null, uncertainty: null, receipt: null, project: { name: 'x', buildingType: null, gfaM2: null } })));
    expect(buf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });
});

describe('report export file name', () => {
  it('downloads with an ASCII file name', () => {
    expect(reportFilename('Stavba M – Šiška', 'C_les (čista)', 'pdf')).toBe('carbon-report_stavba-m-siska_c-les-cista.pdf');
    expect(reportFilename('', '', 'xlsx')).toBe('carbon-report_x_x.xlsx');
  });
});

describe('receipt behind the report', () => {
  it('reuses a stored receipt only while its payload still hashes to the stored SHA-256', () => {
    const meta = {
      generatedAt: '2026-11-13T09:00:00.000Z',
      signed: true,
      project: { name: 'Stavba M', gfaM2: 250 },
      variant: { name: 'C_les', boqFilename: null, ifcFilename: null },
      lineExtras: new Map(),
    };
    const stored = signPayload(buildReceiptPayload(computeVariant(LINES), meta), null).sha256;
    expect(payloadMatchesHash(buildReceiptPayload(computeVariant(LINES), meta), stored)).toBe(true);
    const changed = LINES.map((l) => (l.lineItemId === 1 ? { ...l, quantity: 41 } : l));
    expect(payloadMatchesHash(buildReceiptPayload(computeVariant(changed), meta), stored)).toBe(false);
    expect(payloadMatchesHash(buildReceiptPayload(computeVariant(LINES), { ...meta, signed: false }), stored)).toBe(false);
  });
});
