/**
 * XLSX export of the report (#12): the same data as the PDF, unrounded, one sheet per section.
 * Uses SheetJS, which the BOQ import already depends on.
 */
import * as XLSX from 'xlsx';
import { ELEMENT_TIERS, REPORT_MODULES, type ReportModel } from './model';

type Cell = string | number | boolean | null;

export const REPORT_SHEETS = ['Summary', 'System boundary', 'Results by module', 'Elements', 'Storeys', 'Uncertainty', 'Data sources', 'Lines', 'Excluded'] as const;

const tierLabel = (k: string) => ELEMENT_TIERS.find((t) => t.key === k)?.label ?? k;

export function reportSheets(r: ReportModel): Record<(typeof REPORT_SHEETS)[number], Cell[][]> {
  const summary: Cell[][] = [
    ['CarbonArchitect AI: EPBD-style life-cycle GWP report (EN 15978 / Level(s) 1.2)'],
    [],
    ['Project', r.project.name],
    ['Building type', r.project.buildingType],
    ['Variant', r.variant.name],
    ['Model version', r.variant.modelVersion],
    ['Bill of quantities', r.variant.boqFilename],
    ['IFC model', r.variant.ifcFilename],
    ['Gross floor area (m²)', r.results.gfaM2],
    ['Generated at', r.generatedAt],
    ['Indicator', r.indicator],
    ['Calculation version', r.calcVersion],
    ['Method version', r.methodVersion],
    [],
    ['Result', 'kg CO2e', 'kg CO2e/m²'],
    ['Total A1–C4 (declared stages, D excluded)', r.results.total, r.results.totalPerM2],
    ['Product stage A1–A3', r.results.a1a3, r.results.a1a3PerM2],
    ['Module D (reported separately)', r.results.d, r.results.dPerM2],
    [],
    ['Biogenic carbon', 'kg CO2e'],
    ['Uptake A1–A3', r.biogenic.uptakeA1A3],
    ['Release C3–C4', r.biogenic.releaseC3C4],
    ['Net biogenic A–C', r.biogenic.net],
    ['Total A1–C4 excluding biogenic', r.biogenic.totalExcludingBiogenic],
    ['Note', r.biogenic.note],
    [],
    ['Carbon receipt', r.receipt ? `#${r.receipt.id ?? '–'}` : 'none'],
    ['Receipt SHA-256', r.receipt?.sha256 ?? null],
    ['Receipt signed (HMAC)', r.receipt?.signed ?? null],
    ['Receipt generated at', r.receipt?.generatedAt ?? null],
    [],
    ['National limit value', r.limitCheck ? `${r.limitCheck.label}: ${r.limitCheck.pass === null ? 'not comparable' : r.limitCheck.pass ? 'pass' : 'fail'}` : 'No national limit-value template is available yet; no pass/fail check.'],
  ];

  const boundary: Cell[][] = [
    ['Stage', 'Module', 'Counted lines declaring it', 'Coverage', 'In total'],
    ...r.systemBoundary.stages.map((s) => [s.stage, s.module, s.declaredBy, s.coverage, s.inTotal]),
    [],
    ...r.systemBoundary.notes.map((n) => [n]),
  ];

  const modules: Cell[][] = [
    ['Module', 'Stage', 'kg CO2e', 'kg CO2e/m²', 'Share of total', 'Biogenic part kg CO2e', 'In total', 'Coverage'],
    ...r.results.modules.flatMap((m) => [
      [m.label, null, m.kgCo2e, m.perM2, m.shareOfTotal, m.biogenicKgCo2e, m.inTotal, m.coverage],
      ...m.stages.map((s) => [null, s.stage, s.kgCo2e, r.results.gfaM2 ? s.kgCo2e / r.results.gfaM2 : null, null, null, m.inTotal, null] as Cell[]),
    ]),
    ['Total A1–C4 (D excluded)', null, r.results.total, r.results.totalPerM2, r.results.total !== 0 ? 1 : null, r.biogenic.net, true, null],
  ];

  const elements: Cell[][] = [
    ['Tier', 'IFC class', 'Counted lines', 'A1–A3 kg CO2e', 'A1–C4 kg CO2e'],
    ...r.elements.groups.flatMap((g) => [
      [g.label, null, g.lines, g.a1a3, g.aToC] as Cell[],
      ...g.elementTypes.map((e) => [null, e.elementType, e.lines, e.a1a3, e.aToC] as Cell[]),
    ]),
    [],
    [`${r.elements.linesCounted} of ${r.elements.linesTotal} lines counted`],
    ...r.elements.notes.map((n) => [n]),
  ];

  const storeys: Cell[][] = r.storeys
    ? [
        ['Storey', 'Elevation (m)', 'Lines', ...REPORT_MODULES.filter((m) => m.key !== 'D').map((m) => `${m.key} kg CO2e`), 'Total A1–C4 kg CO2e'],
        ...r.storeys.rows.map((s) => [s.name, s.elevation, s.lines, s.modules['A1-A3'], s.modules['A4-A5'], s.modules.B, s.modules.C, s.total]),
        ['Total', null, null, null, null, null, null, r.storeys.total],
        [],
        ...r.storeys.notes.map((n) => [n]),
      ]
    : [['No IFC model with storeys is attached to this variant.']];

  const u = r.uncertainty;
  const uncertainty: Cell[][] = u
    ? [
        ['Result', 'Calculated', 'Median', 'Mean', 'P5', 'P95', 'P5 per m²', 'P95 per m²'],
        ['Total A1–C4', u.total.deterministic, u.total.median, u.total.mean, u.total.p5, u.total.p95, u.total.perM2?.p5 ?? null, u.total.perM2?.p95 ?? null],
        ['A1–A3', u.a1a3.deterministic, u.a1a3.median, u.a1a3.mean, u.a1a3.p5, u.a1a3.p95, u.a1a3.perM2?.p5 ?? null, u.a1a3.perM2?.p95 ?? null],
        ...u.modules.filter((m) => m.key !== 'A1-A3').map((m) => [m.key, m.summary.deterministic, m.summary.median, m.summary.mean, m.summary.p5, m.summary.p95, null, null] as Cell[]),
        [],
        ['Runs', u.runs],
        ['Seed', u.seed],
        ['Quantity half-widths', ...Object.entries(u.settings.quantity).map(([k, v]) => `${k} ±${(v * 100).toFixed(0)}%`)],
        ['EPD half-widths', ...Object.entries(u.settings.epd).map(([k, v]) => `${k} ±${(v * 100).toFixed(0)}%`)],
        ['Density/thickness half-width', u.settings.conversion],
        [u.note],
      ]
    : [['Uncertainty was not calculated.']];

  const sources: Cell[][] = [
    ['Product', 'Manufacturer', 'Scheme / programme operator', 'EPD number', 'Standard', 'Published', 'Valid until', 'Validity', 'Declared unit', 'Data source', 'External id', 'Quality flags', 'Used by (lines/layers)', 'A1–C4 kg CO2e', 'URL'],
    ...r.dataSources.map((s) => [s.productName, s.manufacturer, s.scheme, s.number, s.standard, s.publicationDate, s.validUntil, s.validity, s.declaredUnit, s.source, s.externalId, s.qualityFlags.join(', '), s.usedBy, s.aToC, s.url]),
  ];

  const lines: Cell[][] = [
    ['Row', 'Description', 'Material', 'IFC class', 'Tier', 'Quantity', 'Unit', 'EPD', ...REPORT_MODULES.map((m) => `${m.key} kg CO2e`), 'A1–C4 kg CO2e'],
    ...r.lines.map((l) => [l.rowIndex, l.description, l.material, l.elementType, tierLabel(l.tier), l.quantity, l.unit, l.epd, ...REPORT_MODULES.map((m) => l.modules[m.key]), l.aToC]),
  ];

  const excluded: Cell[][] = [
    ['Row', 'Description', 'Material', 'Reason (not counted in the total)'],
    ...r.excluded.map((e) => [e.rowIndex, e.description, e.material, e.reason]),
  ];

  return {
    Summary: summary,
    'System boundary': boundary,
    'Results by module': modules,
    Elements: elements,
    Storeys: storeys,
    Uncertainty: uncertainty,
    'Data sources': sources,
    Lines: lines,
    Excluded: excluded,
  };
}

export function renderReportXlsx(r: ReportModel): Buffer {
  const wb = XLSX.utils.book_new();
  const sheets = reportSheets(r);
  for (const name of REPORT_SHEETS) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheets[name]), name);
  wb.Props = { Title: `${r.project.name} – ${r.variant.name}: life-cycle GWP report`, CreatedDate: new Date(r.generatedAt) };
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
