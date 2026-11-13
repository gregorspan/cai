/**
 * Carbon calculation engine. Pure functions, no I/O.
 *   kg_co2e(stage) = quantity × factor × gwp_total(stage) / declared_unit_amount
 * Full precision is kept; rounding happens only in the UI.
 */
import { convert, type CanonicalUnit } from './units';

export const CALC_VERSION = '1.1.0';

/**
 * Version of the calculation method (formula + stage rules), stamped on every stored result row.
 * Bump it whenever the way a stored kg CO₂e is derived changes, so old results stay attributable.
 */
export const METHOD_VERSION = 'a1-d/v1';

/**
 * Plausibility guard: no building material has an A1-A3 GWP above this many kg CO₂e per kg
 * (primary aluminium ≈ 16–20). Larger values mean a wrong declared unit in the source data.
 */
export const MAX_PLAUSIBLE_KG_CO2E_PER_KG = 25;

export const STAGES = [
  'A1-A3', 'A4', 'A5',
  'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7',
  'C1', 'C2', 'C3', 'C4',
  'D',
] as const;
export type Stage = (typeof STAGES)[number];

/** Stages that count towards the A–C total (D is always reported separately). */
export const TOTAL_STAGES = STAGES.filter((s) => s !== 'D') as Exclude<Stage, 'D'>[];

export const STAGE_GROUPS = [
  { key: 'product', label: 'Product A1–A3', stages: ['A1-A3'] },
  { key: 'construction', label: 'Construction A4–A5', stages: ['A4', 'A5'] },
  { key: 'use', label: 'Use B1–B7', stages: ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7'] },
  { key: 'eol', label: 'End of life C1–C4', stages: ['C1', 'C2', 'C3', 'C4'] },
  { key: 'd', label: 'Beyond system D', stages: ['D'] },
] as const satisfies readonly { key: string; label: string; stages: readonly Stage[] }[];
export type StageGroupKey = (typeof STAGE_GROUPS)[number]['key'];

export type MatchStatus = 'auto' | 'confirmed' | 'rejected' | 'needs_review' | 'no_match';

export type EngineEpd = {
  id?: number;
  source: string;
  externalId: string;
  productName: string;
  manufacturer?: string | null;
  manufacturerCountry?: string | null;
  documentCode?: string | null;
  declaredUnit: string;
  declaredUnitAmount: number;
  densityKgM3: number | null;
  validUntil?: string | null;
  sourceUrl?: string | null;
  pdfPage?: number | null;
  /** Only declared stages are present. A missing key means "not declared", never zero. */
  stages: Partial<Record<Stage, number>>;
  qualityFlags?: string[];
};

export type EngineLine = {
  lineItemId: number;
  rowIndex: number;
  description: string;
  materialText: string;
  elementType?: string | null;
  quantity: number;
  unit: CanonicalUnit;
  thicknessM?: number | null;
  densityKgM3?: number | null;
  match: {
    status: MatchStatus;
    confidence: number;
    epd: EngineEpd | null;
  } | null;
  /**
   * Confirmed layer rows (issue #2). When present, the line is calculated per layer (each with its
   * own quantity and match) and the line total is the sum of its layers; the line's own match is
   * not used.
   */
  layers?: EngineLayer[] | null;
};

export type EngineLayer = {
  layerId: number;
  layerIndex: number;
  materialText: string;
  quantity: number;
  unit: CanonicalUnit;
  thicknessM?: number | null;
  densityKgM3?: number | null;
  match: EngineLine['match'];
};

export type StageResult = { stage: Stage; gwpPerDeclaredUnit: number; kgCo2e: number };

export type LineResult = {
  lineItemId: number;
  rowIndex: number;
  description: string;
  materialText: string;
  elementType: string | null;
  quantity: number;
  unit: CanonicalUnit;
  thicknessM: number | null;
  densityKgM3: number | null;
  epd: EngineEpd | null;
  matchStatus: MatchStatus | null;
  /** status after conversion checks (a failed conversion downgrades to needs_review) */
  effectiveStatus: MatchStatus;
  confidence: number;
  conversion: { ok: boolean; factor: number | null; note: string };
  /** quantity expressed in the EPD declared unit (null if not convertible) */
  quantityInDeclaredUnit: number | null;
  stages: StageResult[];
  included: boolean;
  exclusionReason: string | null;
  declaredStages: Stage[];
  a1a3: number | null;
  aToC: number | null;
  d: number | null;
  /** Only on lines calculated per layer: one result per layer, in layer order. */
  layers?: LayerResult[];
};

export type LayerResult = Omit<LineResult, 'layers'> & { layerId: number; layerIndex: number };

const INCLUDED_STATUSES: MatchStatus[] = ['auto', 'confirmed'];

export function computeLine(line: EngineLine): LineResult {
  if (line.layers?.length) return computeLayeredLine(line, line.layers);
  const base = {
    lineItemId: line.lineItemId,
    rowIndex: line.rowIndex,
    description: line.description,
    materialText: line.materialText,
    elementType: line.elementType ?? null,
    quantity: line.quantity,
    unit: line.unit,
    thicknessM: line.thicknessM ?? null,
    densityKgM3: line.densityKgM3 ?? null,
    matchStatus: line.match?.status ?? null,
    confidence: line.match?.confidence ?? 0,
  };
  const excluded = (
    reason: string,
    status: MatchStatus,
    extra: Partial<LineResult> = {}
  ): LineResult => ({
    ...base,
    epd: line.match?.epd ?? null,
    effectiveStatus: status,
    conversion: { ok: false, factor: null, note: '' },
    quantityInDeclaredUnit: null,
    stages: [],
    included: false,
    exclusionReason: reason,
    declaredStages: line.match?.epd ? declaredStagesOf(line.match.epd) : [],
    a1a3: null,
    aToC: null,
    d: null,
    ...extra,
  });

  if (!Number.isFinite(line.quantity)) return excluded('quantity is not a number', 'no_match');
  if (!line.match) return excluded('not matched yet', 'no_match');
  const { status, epd } = line.match;
  if (status === 'rejected') return excluded('match rejected by user', 'rejected');
  if (!epd || status === 'no_match') return excluded('no EPD found', 'no_match');
  if (!(epd.declaredUnitAmount > 0)) {
    return excluded(`EPD declared unit amount is ${epd.declaredUnitAmount}`, 'needs_review');
  }

  // Density: the designer's density from the BOQ wins; otherwise the EPD density.
  const lineDensity = line.densityKgM3 ?? null;
  const density = lineDensity ?? epd.densityKgM3 ?? null;
  const densitySource =
    lineDensity !== null ? 'from bill of quantities' : epd.densityKgM3 !== null ? 'from EPD' : undefined;

  const conv = convert({
    from: line.unit,
    to: epd.declaredUnit,
    densityKgM3: density,
    densitySource,
    thicknessM: line.thicknessM ?? null,
  });
  if (!conv.ok) {
    return excluded(`conversion: ${conv.note}`, 'needs_review', {
      conversion: { ok: false, factor: null, note: conv.note },
    });
  }

  const qtyDu = line.quantity * conv.factor;
  const stages: StageResult[] = [];
  for (const stage of STAGES) {
    const v = epd.stages[stage];
    if (v === undefined || v === null || !Number.isFinite(v)) continue;
    stages.push({ stage, gwpPerDeclaredUnit: v, kgCo2e: (qtyDu * v) / epd.declaredUnitAmount });
  }
  const sum = (filter: (s: Stage) => boolean) => {
    const hits = stages.filter((s) => filter(s.stage));
    return hits.length ? hits.reduce((a, s) => a + s.kgCo2e, 0) : null;
  };

  const result: LineResult = {
    ...base,
    epd,
    effectiveStatus: status,
    conversion: { ok: true, factor: conv.factor, note: conv.note },
    quantityInDeclaredUnit: qtyDu,
    stages,
    included: true,
    exclusionReason: null,
    declaredStages: stages.map((s) => s.stage),
    a1a3: sum((s) => s === 'A1-A3'),
    aToC: sum((s) => s !== 'D'),
    d: sum((s) => s === 'D'),
  };

  if ((epd.qualityFlags ?? []).includes('gwp_implausible')) {
    return { ...result, included: false, effectiveStatus: 'needs_review', exclusionReason: 'EPD flagged gwp_implausible (declared unit likely wrong in the source); choose another EPD' };
  }
  const massKg = lineMassKg(line);
  if (massKg && result.a1a3 !== null && Math.abs(result.a1a3 / massKg) > MAX_PLAUSIBLE_KG_CO2E_PER_KG) {
    const perKg = result.a1a3 / massKg;
    return {
      ...result,
      included: false,
      effectiveStatus: 'needs_review',
      exclusionReason: `implausible: A1-A3 = ${perKg.toFixed(1)} kg CO₂e per kg of material (limit ${MAX_PLAUSIBLE_KG_CO2E_PER_KG}); check the EPD declared unit`,
    };
  }

  if (!INCLUDED_STATUSES.includes(status)) {
    return {
      ...result,
      included: false,
      exclusionReason: `match needs review (confidence ${line.match.confidence.toFixed(2)}): confirm it to include this line`,
    };
  }
  if (result.a1a3 === null) {
    return { ...result, included: false, exclusionReason: 'EPD does not declare A1-A3' };
  }
  return result;
}

/**
 * A line with layers: every layer is calculated like a line of its own (quantity, unit conversion,
 * EPD, plausibility guard, review status). The line's stage values are the sums over its layers.
 * The line is counted only when every layer is counted; otherwise it is excluded with the first
 * failing layer's reason, so a half-matched build-up never enters the total.
 */
function computeLayeredLine(line: EngineLine, layers: EngineLayer[]): LineResult {
  const parts: LayerResult[] = [...layers]
    .sort((a, b) => a.layerIndex - b.layerIndex)
    .map((l) => ({
      ...computeLine({
        lineItemId: line.lineItemId,
        rowIndex: line.rowIndex,
        description: line.description,
        materialText: l.materialText,
        elementType: line.elementType ?? null,
        quantity: l.quantity,
        unit: l.unit,
        thicknessM: l.thicknessM ?? null,
        densityKgM3: l.densityKgM3 ?? null,
        match: l.match,
      }),
      layerId: l.layerId,
      layerIndex: l.layerIndex,
    }));

  const stages: StageResult[] = [];
  for (const stage of STAGES) {
    const hits = parts.flatMap((p) => p.stages.filter((s) => s.stage === stage));
    // gwpPerDeclaredUnit differs per layer (see `layers`); the line only carries the sum.
    if (hits.length) stages.push({ stage, gwpPerDeclaredUnit: 0, kgCo2e: hits.reduce((a, s) => a + s.kgCo2e, 0) });
  }
  const total = (pick: (p: LayerResult) => number | null) => {
    const vals = parts.map(pick).filter((v): v is number => v !== null);
    return vals.length ? vals.reduce((a, v) => a + v, 0) : null;
  };
  const failing = parts.find((p) => !p.included);
  const statuses = parts.map((p) => p.matchStatus);
  const matchStatus: MatchStatus | null = statuses.includes(null)
    ? null
    : failing
      ? failing.matchStatus
      : statuses.includes('auto')
        ? 'auto'
        : 'confirmed';
  const allConverted = parts.every((p) => p.conversion.ok);

  return {
    lineItemId: line.lineItemId,
    rowIndex: line.rowIndex,
    description: line.description,
    materialText: line.materialText,
    elementType: line.elementType ?? null,
    quantity: line.quantity,
    unit: line.unit,
    thicknessM: line.thicknessM ?? null,
    densityKgM3: line.densityKgM3 ?? null,
    epd: null,
    matchStatus,
    effectiveStatus: failing ? failing.effectiveStatus : (matchStatus ?? 'no_match'),
    confidence: Math.min(...parts.map((p) => p.confidence)),
    conversion: {
      ok: allConverted,
      factor: null,
      note: parts.map((p) => `layer ${p.layerIndex}: ${p.conversion.note || p.exclusionReason || '–'}`).join('; '),
    },
    quantityInDeclaredUnit: null,
    stages,
    included: !failing,
    exclusionReason: failing ? `layer ${failing.layerIndex} (${failing.materialText}): ${failing.exclusionReason}` : null,
    declaredStages: STAGES.filter((s) => parts.every((p) => p.declaredStages.includes(s))),
    a1a3: total((p) => p.a1a3),
    aToC: total((p) => p.aToC),
    d: total((p) => p.d),
    layers: parts,
  };
}

/** Mass of the line in kg when it can be derived from the line itself (null otherwise). */
export function lineMassKg(line: Pick<EngineLine, 'quantity' | 'unit' | 'densityKgM3' | 'thicknessM'>): number | null {
  const d = line.densityKgM3 ?? null;
  switch (line.unit) {
    case 'kg':
      return line.quantity;
    case 't':
      return line.quantity * 1000;
    case 'm3':
      return d && d > 0 ? line.quantity * d : null;
    case 'm2':
      return d && d > 0 && line.thicknessM && line.thicknessM > 0 ? line.quantity * line.thicknessM * d : null;
    default:
      return null;
  }
}

function declaredStagesOf(epd: EngineEpd): Stage[] {
  return STAGES.filter((s) => epd.stages[s] !== undefined && epd.stages[s] !== null);
}

export type Breakdown = { key: string; a1a3: number; aToC: number; lines: number };

export type VariantResult = {
  calcVersion: string;
  lines: LineResult[];
  totals: {
    'A1-A3': number;
    'A-C_declared': number;
    D: number;
    perM2A1A3: number | null;
    perM2AToC: number | null;
  };
  byStage: Record<Stage, number>;
  byStageGroup: Record<StageGroupKey, number>;
  byElementType: Breakdown[];
  byMaterial: Breakdown[];
  hotspots: LineResult[];
  excluded: { lineItemId: number; rowIndex: number; description: string; materialText: string; reason: string }[];
  coverage: {
    linesTotal: number;
    linesIncluded: number;
    pctIncluded: number;
    /** per stage: number of included lines whose EPD declares it */
    stageLines: Record<Stage, number>;
    /** stages declared by every included line */
    fullyDeclared: Stage[];
    /** stages undeclared on at least one included line */
    partiallyDeclared: Stage[];
  };
};

function emptyStageRecord(): Record<Stage, number> {
  return Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
}

export function computeVariant(lines: EngineLine[], opts: { gfaM2?: number | null } = {}): VariantResult {
  const sorted = [...lines].sort((a, b) => a.rowIndex - b.rowIndex || a.lineItemId - b.lineItemId);
  const results = sorted.map(computeLine);
  const included = results.filter((r) => r.included);

  const byStage = emptyStageRecord();
  const stageLines = emptyStageRecord();
  for (const r of included) {
    for (const s of r.stages) {
      byStage[s.stage] += s.kgCo2e;
      stageLines[s.stage] += 1;
    }
  }
  const byStageGroup = Object.fromEntries(
    STAGE_GROUPS.map((g) => [g.key, (g.stages as readonly Stage[]).reduce((a, s) => a + byStage[s], 0)])
  ) as Record<StageGroupKey, number>;

  const a1a3 = byStage['A1-A3'];
  const aToC = TOTAL_STAGES.reduce((a, s) => a + byStage[s], 0);
  const gfa = opts.gfaM2 && opts.gfaM2 > 0 ? opts.gfaM2 : null;

  const breakdown = (keyOf: (r: LineResult) => string): Breakdown[] => {
    const m = new Map<string, Breakdown>();
    for (const r of included) {
      const k = keyOf(r);
      const b = m.get(k) ?? { key: k, a1a3: 0, aToC: 0, lines: 0 };
      b.a1a3 += r.a1a3 ?? 0;
      b.aToC += r.aToC ?? 0;
      b.lines += 1;
      m.set(k, b);
    }
    return [...m.values()].sort((x, y) => y.a1a3 - x.a1a3 || x.key.localeCompare(y.key));
  };

  const hotspots = [...included]
    .sort((x, y) => (y.a1a3 ?? 0) - (x.a1a3 ?? 0) || x.rowIndex - y.rowIndex)
    .slice(0, 10);

  return {
    calcVersion: CALC_VERSION,
    lines: results,
    totals: {
      'A1-A3': a1a3,
      'A-C_declared': aToC,
      D: byStage.D,
      perM2A1A3: gfa ? a1a3 / gfa : null,
      perM2AToC: gfa ? aToC / gfa : null,
    },
    byStage,
    byStageGroup,
    byElementType: breakdown((r) => r.elementType ?? 'unknown'),
    byMaterial: breakdown((r) => r.materialText),
    hotspots,
    excluded: results
      .filter((r) => !r.included)
      .map((r) => ({
        lineItemId: r.lineItemId,
        rowIndex: r.rowIndex,
        description: r.description,
        materialText: r.materialText,
        reason: r.exclusionReason ?? 'excluded',
      })),
    coverage: {
      linesTotal: results.length,
      linesIncluded: included.length,
      pctIncluded: results.length ? (included.length / results.length) * 100 : 0,
      stageLines,
      fullyDeclared: STAGES.filter((s) => included.length > 0 && stageLines[s] === included.length),
      partiallyDeclared: STAGES.filter((s) => stageLines[s] > 0 && stageLines[s] < included.length),
    },
  };
}
