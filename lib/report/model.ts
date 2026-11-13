/**
 * EPBD-style report (#12): the data behind the PDF and XLSX export, structured along EN 15978
 * and Level(s) indicator 1.2 (life-cycle global warming potential). Pure function, no I/O: every
 * number here is copied or summed from the engine result, the storey split (P4), the biogenic
 * part (N1) and the Monte Carlo summary (N2). Nothing is recalculated and nothing is rounded;
 * the renderers round for display only.
 */
import {
  CALC_VERSION,
  METHOD_VERSION,
  STAGE_GROUPS,
  STAGES,
  type EngineEpd,
  type LineResult,
  type Stage,
  type StageGroupKey,
  type VariantResult,
} from '@/lib/calc/engine';
import type { McSummary, McVariantResult } from '@/lib/calc/montecarlo';
import type { StoreyRow } from '@/lib/calc/storeys';
import type { UncertaintySettings } from '@/lib/calc/uncertainty';
import { currentQualityFlags, isEpdValid } from '@/lib/epd/quality';
import type { LimitCheck, LimitTemplate } from './limits';

export const REPORT_SCHEMA = 'carbonarchitect.report/1';

/** The indicator every value in the report is expressed in. */
export const REPORT_INDICATOR = 'GWP-total (EN 15804+A2 / EN 15978), kg CO2e';

/** Reporting modules of EN 15978 / Level(s) 1.2. D is reported, never added to the total. */
export const REPORT_MODULES = [
  { key: 'A1-A3', group: 'product', label: 'Product stage (A1–A3)' },
  { key: 'A4-A5', group: 'construction', label: 'Construction process (A4–A5)' },
  { key: 'B', group: 'use', label: 'Use stage (B1–B7)' },
  { key: 'C', group: 'eol', label: 'End of life (C1–C4)' },
  { key: 'D', group: 'd', label: 'Beyond the system boundary (D)' },
] as const satisfies readonly { key: string; group: StageGroupKey; label: string }[];
export type ReportModuleKey = (typeof REPORT_MODULES)[number]['key'];

const MODULE_STAGES = Object.fromEntries(
  REPORT_MODULES.map((m) => [m.key, STAGE_GROUPS.find((g) => g.key === m.group)!.stages as readonly Stage[]])
) as Record<ReportModuleKey, readonly Stage[]>;

// ---------------------------------------------------------------------------------------------
// Building elements: EU Tier 1 core structure, Tier 2 shell and technical systems

export const ELEMENT_TIERS = [
  { key: 'tier1_core', label: 'Tier 1: core structure (foundations, load-bearing frame, floors, walls, roof structure, stairs)' },
  { key: 'tier2_shell', label: 'Tier 2: shell, openings and finishes (windows, doors, curtain walls, coverings)' },
  { key: 'tier2_technical', label: 'Tier 2: technical building systems (HVAC, plumbing, electrical)' },
  { key: 'unclassified', label: 'Not classified (no or unknown IFC class)' },
] as const;
export type ElementTier = (typeof ELEMENT_TIERS)[number]['key'];

const TIER1 = new Set([
  'ifcfooting', 'ifcpile', 'ifccolumn', 'ifcbeam', 'ifcslab', 'ifcwall', 'ifcwallstandardcase', 'ifcwallelementedcase',
  'ifcmember', 'ifcroof', 'ifcstair', 'ifcstairflight', 'ifcramp', 'ifcrampflight', 'ifcplate', 'ifcchimney',
]);
const TIER2_SHELL = new Set([
  'ifcwindow', 'ifcdoor', 'ifccurtainwall', 'ifccovering', 'ifcrailing', 'ifcshadingdevice',
]);
const TECHNICAL = /^ifc(flow|distribution|pipe|duct|cable|electric|light|sanitary|airterminal|pump|boiler|chiller|fan|valve|tank|unitaryequipment|energyconversion|spaceheater|solardevice|firesuppression|communicationsappliance|alarm|sensor|actuator|controller|outlet|switchingdevice|protectivedevice|transformer|burner|coil|compressor|condenser|cooledbeam|coolingtower|damper|evaporat|filter|heatexchanger|humidifier|motorconnection|airtoair|medicaldevice|stackterminal|wasteterminal|interceptor|junctionbox)/;

/** Tier of a line from its IFC class (the BOQ's element type). A heuristic, documented in DECISIONS. */
export function elementTier(elementType: string | null | undefined): ElementTier {
  const t = (elementType ?? '').trim().toLowerCase().replace(/type$/, '');
  if (!t) return 'unclassified';
  if (TIER1.has(t)) return 'tier1_core';
  if (TIER2_SHELL.has(t)) return 'tier2_shell';
  if (TECHNICAL.test(t)) return 'tier2_technical';
  return 'unclassified';
}

// ---------------------------------------------------------------------------------------------
// Input and output types

export type ReportEpdDetails = {
  scheme: string | null;
  standard: string | null;
  publicationDate: string | null;
};

export type ReportInput = {
  /** ISO timestamp; the EPD validity is judged on its date */
  generatedAt: string;
  project: { name: string; buildingType: string | null; gfaM2: number | null };
  variant: { name: string; boqFilename: string | null; ifcFilename: string | null; modelVersion: number | null };
  /** Engine result with all stages and biogenic carbon included (GWP-total, what is signed) */
  result: VariantResult;
  /** EPD details the engine does not carry (#4), by EPD id */
  epdDetails?: Record<number, ReportEpdDetails>;
  /** `aggregateByStorey` rows (P4); null or empty when the variant has no IFC model */
  storeys: StoreyRow[] | null;
  /** Monte Carlo summary for this variant (N2); null when not run */
  uncertainty: { runs: number; seed: number; settings: UncertaintySettings; result: McVariantResult } | null;
  /** The carbon receipt the report is backed by */
  receipt: { id: number | null; sha256: string; signed: boolean; generatedAt: string } | null;
  /** National limit-value template; none exists yet (see ./limits) */
  limitTemplate?: LimitTemplate | null;
};

export type ModuleCoverage = 'all_lines' | 'some_lines' | 'not_declared';

export type ReportStageBoundary = {
  stage: Stage;
  module: ReportModuleKey;
  /** counted lines whose EPD declares this stage */
  declaredBy: number;
  coverage: ModuleCoverage;
  /** whether the stage is part of the A–C total (D never is) */
  inTotal: boolean;
};

export type ReportModuleResult = {
  key: ReportModuleKey;
  label: string;
  stages: { stage: Stage; kgCo2e: number }[];
  kgCo2e: number;
  perM2: number | null;
  /** share of the A–C total (null for D, and when the total is 0) */
  shareOfTotal: number | null;
  /** biogenic part included in `kgCo2e` (N1) */
  biogenicKgCo2e: number;
  inTotal: boolean;
  coverage: ModuleCoverage;
};

export type ReportElementGroup = {
  tier: ElementTier;
  label: string;
  elementTypes: { elementType: string; lines: number; a1a3: number; aToC: number }[];
  lines: number;
  a1a3: number;
  aToC: number;
};

export type ReportStorey = {
  name: string;
  elevation: number | null;
  lines: number;
  modules: Record<Exclude<ReportModuleKey, 'D'>, number>;
  total: number;
};

export type ReportDataSource = {
  key: string;
  source: string;
  externalId: string;
  productName: string;
  manufacturer: string | null;
  scheme: string | null;
  /** EPD registration number */
  number: string | null;
  standard: string | null;
  publicationDate: string | null;
  validUntil: string | null;
  validity: 'valid' | 'expired' | 'unknown';
  declaredUnit: string;
  qualityFlags: string[];
  url: string | null;
  /** counted lines (or layers) using this EPD */
  usedBy: number;
  /** A–C kg CO₂e of those lines/layers */
  aToC: number;
};

export type ReportLine = {
  rowIndex: number;
  description: string;
  material: string;
  elementType: string | null;
  tier: ElementTier;
  quantity: number;
  unit: string;
  epd: string;
  modules: Record<ReportModuleKey, number | null>;
  aToC: number;
};

export type ReportRange = McSummary & { perM2: { median: number; p5: number; p95: number } | null };

export type ReportModel = {
  schema: typeof REPORT_SCHEMA;
  generatedAt: string;
  calcVersion: string;
  methodVersion: string;
  indicator: string;
  project: ReportInput['project'];
  variant: ReportInput['variant'];
  systemBoundary: {
    stages: ReportStageBoundary[];
    /** modules with at least one declaring line */
    modulesReported: ReportModuleKey[];
    notes: string[];
  };
  elements: { groups: ReportElementGroup[]; linesCounted: number; linesTotal: number; notes: string[] };
  results: {
    modules: ReportModuleResult[];
    /** A1–C4 over the declared stages; D excluded */
    total: number;
    totalPerM2: number | null;
    a1a3: number;
    a1a3PerM2: number | null;
    d: number;
    dPerM2: number | null;
    gfaM2: number | null;
  };
  storeys: { rows: ReportStorey[]; total: number; notes: string[] } | null;
  biogenic: {
    uptakeA1A3: number;
    releaseC3C4: number;
    net: number;
    /** A–C total without the biogenic part (GWP-fossil + GWP-luluc where the EPD declares the split) */
    totalExcludingBiogenic: number;
    linesWithoutSplit: number;
    note: string;
  };
  uncertainty: {
    runs: number;
    seed: number;
    settings: UncertaintySettings;
    total: ReportRange;
    a1a3: ReportRange;
    modules: { key: ReportModuleKey; summary: McSummary }[];
    note: string;
  } | null;
  dataSources: ReportDataSource[];
  lines: ReportLine[];
  excluded: { rowIndex: number; description: string; material: string; reason: string }[];
  receipt: ReportInput['receipt'];
  limitCheck: LimitCheck | null;
};

// ---------------------------------------------------------------------------------------------

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const epdKey = (e: EngineEpd) => (e.id != null ? `id:${e.id}` : `${e.source}:${e.externalId}`);
const moduleOf = (stage: Stage): ReportModuleKey => REPORT_MODULES.find((m) => MODULE_STAGES[m.key].includes(stage))!.key;

function coverageOf(declaredBy: number, counted: number): ModuleCoverage {
  if (declaredBy === 0) return 'not_declared';
  return declaredBy === counted ? 'all_lines' : 'some_lines';
}

function lineModules(l: Pick<LineResult, 'stages'>): Record<ReportModuleKey, number | null> {
  return Object.fromEntries(
    REPORT_MODULES.map((m) => {
      const hits = l.stages.filter((s) => MODULE_STAGES[m.key].includes(s.stage));
      return [m.key, hits.length ? sum(hits.map((s) => s.kgCo2e)) : null];
    })
  ) as Record<ReportModuleKey, number | null>;
}

export function buildReport(input: ReportInput): ReportModel {
  const { result } = input;
  if (!result.biogenic.included) throw new Error('the report is built from GWP-total (biogenic carbon included)');
  const counted = result.lines.filter((l) => l.included);
  const gfa = input.project.gfaM2 && input.project.gfaM2 > 0 ? input.project.gfaM2 : null;
  const perM2 = (v: number) => (gfa ? v / gfa : null);
  const total = result.totals['A-C_declared'];

  // System boundary
  const stages: ReportStageBoundary[] = STAGES.map((stage) => ({
    stage,
    module: moduleOf(stage),
    declaredBy: result.coverage.stageLines[stage],
    coverage: coverageOf(result.coverage.stageLines[stage], counted.length),
    inTotal: stage !== 'D',
  }));
  const modulesReported = REPORT_MODULES.filter((m) => stages.some((s) => s.module === m.key && s.declaredBy > 0)).map((m) => m.key);
  const boundaryNotes = [
    'Embodied carbon of the building materials only, as declared in their EPDs. Operational energy and water use (B6, B7) of the building are not modelled.',
    'A stage an EPD does not declare is reported as not declared, never as zero.',
    'Module D (benefits and loads beyond the system boundary) is reported separately and never added to the total.',
  ];

  // Modules
  const modules: ReportModuleResult[] = REPORT_MODULES.map((m) => {
    const st = MODULE_STAGES[m.key].map((stage) => ({ stage, kgCo2e: result.byStage[stage] }));
    const kg = result.byStageGroup[m.group];
    const inTotal = m.key !== 'D';
    const declared = MODULE_STAGES[m.key].map((s) => result.coverage.stageLines[s]);
    const cov: ModuleCoverage = declared.every((d) => d === 0)
      ? 'not_declared'
      : counted.length > 0 && declared.some((d) => d === counted.length)
        ? 'all_lines'
        : 'some_lines';
    return {
      key: m.key,
      label: m.label,
      stages: st,
      kgCo2e: kg,
      perM2: perM2(kg),
      shareOfTotal: inTotal && total !== 0 ? kg / total : null,
      biogenicKgCo2e: sum(MODULE_STAGES[m.key].map((s) => result.biogenic.byStage[s])),
      inTotal,
      coverage: cov,
    };
  });

  // Elements by tier and IFC class
  const groups: ReportElementGroup[] = ELEMENT_TIERS.map((t) => ({ tier: t.key, label: t.label, elementTypes: [], lines: 0, a1a3: 0, aToC: 0 }));
  for (const l of counted) {
    const g = groups.find((x) => x.tier === elementTier(l.elementType))!;
    const name = l.elementType?.trim() || 'unknown';
    let et = g.elementTypes.find((x) => x.elementType === name);
    if (!et) g.elementTypes.push((et = { elementType: name, lines: 0, a1a3: 0, aToC: 0 }));
    et.lines += 1;
    et.a1a3 += l.a1a3 ?? 0;
    et.aToC += l.aToC ?? 0;
    g.lines += 1;
    g.a1a3 += l.a1a3 ?? 0;
    g.aToC += l.aToC ?? 0;
  }
  for (const g of groups) g.elementTypes.sort((a, b) => b.aToC - a.aToC || a.elementType.localeCompare(b.elementType));

  // Storeys (P4): the storey groups are the A–C modules
  const storeyRows = input.storeys?.length
    ? input.storeys.map((r) => ({
        name: r.name,
        elevation: r.elevation,
        lines: r.lines,
        modules: { 'A1-A3': r.groups.product, 'A4-A5': r.groups.construction, B: r.groups.use, C: r.groups.eol },
        total: r.total,
      }))
    : null;

  // Data sources: every EPD behind a counted line or layer
  const sources = new Map<string, ReportDataSource>();
  const today = input.generatedAt.slice(0, 10);
  const addSource = (epd: EngineEpd, aToC: number | null) => {
    const k = epdKey(epd);
    let s = sources.get(k);
    if (!s) {
      const d = epd.id != null ? input.epdDetails?.[epd.id] : undefined;
      const valid = isEpdValid(epd.validUntil, today);
      s = {
        key: k,
        source: epd.source,
        externalId: epd.externalId,
        productName: epd.productName,
        manufacturer: epd.manufacturer ?? null,
        scheme: d?.scheme ?? null,
        number: epd.documentCode ?? null,
        standard: d?.standard ?? null,
        publicationDate: d?.publicationDate ?? null,
        validUntil: epd.validUntil ?? null,
        validity: valid === null ? 'unknown' : valid ? 'valid' : 'expired',
        declaredUnit: `${epd.declaredUnitAmount} ${epd.declaredUnit}`,
        qualityFlags: currentQualityFlags(epd.qualityFlags ?? [], epd.validUntil, today),
        url: epd.sourceUrl ?? null,
        usedBy: 0,
        aToC: 0,
      };
      sources.set(k, s);
    }
    s.usedBy += 1;
    s.aToC += aToC ?? 0;
  };
  for (const l of counted) {
    const parts = l.layers ?? [l];
    for (const p of parts) if (p.epd) addSource(p.epd, p.aToC);
  }
  const dataSources = [...sources.values()].sort((a, b) => b.aToC - a.aToC || a.productName.localeCompare(b.productName));

  const lines: ReportLine[] = counted.map((l) => ({
    rowIndex: l.rowIndex,
    description: l.description,
    material: l.materialText,
    elementType: l.elementType,
    tier: elementTier(l.elementType),
    quantity: l.quantity,
    unit: l.unit,
    epd: l.layers ? l.layers.map((p) => p.epd?.productName ?? '–').join(' + ') : (l.epd?.productName ?? '–'),
    modules: lineModules(l),
    aToC: l.aToC ?? 0,
  }));

  // Biogenic (N1)
  const bioTotal = sum(STAGES.filter((s) => s !== 'D').map((s) => result.biogenic.byStage[s]));
  const bio = result.biogenic;
  const biogenicNote =
    `All results are GWP-total and include biogenic carbon. Carbon stored in bio-based materials is reported as uptake in A1–A3 ` +
    `and its release at end of life in C3/C4, so the net effect over the life cycle is shown. ` +
    (bio.linesWithoutSplit > 0
      ? `${bio.linesWithoutSplit} of ${counted.length} counted lines have no usable GWP split in their EPD (biogenic data not available); their GWP-total is used and their biogenic part is not shown separately.`
      : 'Every counted line has an EPD with a usable GWP split.');

  // Uncertainty (N2)
  const range = (s: McSummary): ReportRange => ({
    ...s,
    perM2: gfa ? { median: s.median / gfa, p5: s.p5 / gfa, p95: s.p95 / gfa } : null,
  });
  const u = input.uncertainty;
  const uncertainty = u
    ? {
        runs: u.runs,
        seed: u.seed,
        settings: u.settings,
        total: range(u.result.aToC),
        a1a3: range(u.result.a1a3),
        modules: REPORT_MODULES.map((m) => ({ key: m.key, summary: u.result.byStageGroup[m.group] })),
        note:
          `Monte Carlo simulation, ${u.runs.toLocaleString('en-US')} runs (seed ${u.seed}), symmetric triangular distributions on quantities ` +
          `(by quantity source), EPD values (by data quality) and conversion inputs. The reported value is the deterministic calculation; ` +
          `P5–P95 is the range that 90 % of the runs fall in.`,
      }
    : null;

  const base: Omit<ReportModel, 'limitCheck'> = {
    schema: REPORT_SCHEMA,
    generatedAt: input.generatedAt,
    calcVersion: result.calcVersion ?? CALC_VERSION,
    methodVersion: METHOD_VERSION,
    indicator: REPORT_INDICATOR,
    project: input.project,
    variant: input.variant,
    systemBoundary: { stages, modulesReported, notes: boundaryNotes },
    elements: {
      groups,
      linesCounted: counted.length,
      linesTotal: result.coverage.linesTotal,
      notes: ['Elements are assigned to a tier by their IFC class (element type in the bill of quantities).'],
    },
    results: {
      modules,
      total,
      totalPerM2: perM2(total),
      a1a3: result.totals['A1-A3'],
      a1a3PerM2: perM2(result.totals['A1-A3']),
      d: result.totals.D,
      dPerM2: perM2(result.totals.D),
      gfaM2: gfa,
    },
    storeys: storeyRows
      ? {
          rows: storeyRows,
          total: sum(storeyRows.map((r) => r.total)),
          notes: ['Each material line takes the storey of its IFC elements; a line spanning several storeys is split by element volume (area, then count, if missing).'],
        }
      : null,
    biogenic: {
      uptakeA1A3: bio.uptakeA1A3,
      releaseC3C4: bio.releaseC3C4,
      net: bioTotal,
      totalExcludingBiogenic: total - bioTotal,
      linesWithoutSplit: bio.linesWithoutSplit,
      note: biogenicNote,
    },
    uncertainty,
    dataSources,
    lines,
    excluded: result.excluded.map((e) => ({ rowIndex: e.rowIndex, description: e.description, material: e.materialText, reason: e.reason })),
    receipt: input.receipt,
  };
  return { ...base, limitCheck: input.limitTemplate ? input.limitTemplate.check(base) : null };
}
