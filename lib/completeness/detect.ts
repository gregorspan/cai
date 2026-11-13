/**
 * Missing data detection and GWP impact prioritisation (#23). Pure, DB-free and tested.
 *
 * Input: the engine's line results (lib/calc/engine.ts) plus facts about the import (IFC elements,
 * build-up rows) and, optionally, long-term inputs (#16). Output: a list of issues, each with an
 * estimated GWP range or "unknown", a priority, and advice; plus a completeness summary.
 * Criteria live in ./config.ts. The LLM is never involved here.
 */
import { TOTAL_STAGES, type LineResult, type LayerResult, type Stage } from '@/lib/calc/engine';
import { convert } from '@/lib/calc/units';
import { currentQualityFlags } from '@/lib/epd/quality';
import {
  CONSISTENCY,
  FACTOR_UNCERTAINTY,
  MATERIAL_CATEGORIES,
  MIN_PRIORITY,
  PRIORITY_ORDER,
  PRIORITY_RULES,
  REFERENCE_SOURCE,
  STRUCTURAL_ELEMENT,
  type MaterialCategory,
  type Priority,
} from './config';
import { adviceFor } from './advice';

export type IssueCode =
  | 'element_not_in_boq'
  | 'element_no_material'
  | 'missing_quantity'
  | 'missing_thickness'
  | 'missing_density'
  | 'layers_missing'
  | 'no_epd'
  | 'match_needs_review'
  | 'gwp_factor_missing'
  | 'gwp_factor_incompatible'
  | 'factor_uncertain'
  | 'service_life_missing'
  | 'operational_energy_missing'
  | 'energy_factor_missing'
  | 'stages_missing'
  | 'possible_duplicate'
  | 'quantity_mismatch_ifc'
  | 'mixed_units';

export type IssueScope =
  | { kind: 'line'; lineItemId: number; rowIndex: number; material: string; description: string; elementType: string | null; layerIndex?: number }
  | { kind: 'element'; globalId: string; ifcType: string; label: string }
  | { kind: 'building' };

export type Impact =
  | { kind: 'range'; lowKg: number; highKg: number; basis: string; reference: string }
  | { kind: 'unknown'; reason: string };

export type Advice = {
  /** What information is missing */
  missing: string;
  /** Why it is needed */
  why: string;
  /** How it could affect the GWP */
  effect: string;
  /** Where to get it */
  where: string;
  /** What the user can supply or confirm in the app (null = must be fixed in the source files) */
  supply: 'thickness' | 'density' | 'quantity' | 'epd' | 'confirm_match' | 'layers' | 'source_file' | 'long_term' | null;
};

export type Issue = {
  /** Stable id, e.g. "missing_density:line:42" */
  id: string;
  code: IssueCode;
  category: 'ifc' | 'lca' | 'consistency' | 'long_term';
  scope: IssueScope;
  missingFields: string[];
  /** true when the affected GWP is already in the total (the issue is about its reliability) */
  counted: boolean;
  /** Contribution range of the affected part (A1-A3), or unknown. */
  impact: Impact;
  /** How much the total could move because of this issue (kg, ≥ 0); null when unknown. */
  swingKg: number | null;
  priority: Priority;
  priorityReason: string;
  detail: string;
  advice: Advice;
};

export type ElementFact = {
  globalId: string;
  ifcType: string;
  label: string;
  materialNames: string[];
  volumeM3: number | null;
  areaM2: number | null;
  /** Line items that name this element (BOQ GlobalId or reverse link). */
  lineItemIds: number[];
};

export type LineFact = {
  lineItemId: number;
  ifcGlobalId: string | null;
  /** The row names two or more layers with thicknesses (lib/layers looksLikeBuildUp) */
  buildUp: boolean;
  /** Layers proposed by split_layers that are not confirmed yet */
  proposedLayers: number;
};

/**
 * Long-term (whole-life) inputs from #16. Optional: when absent, the long-term checks report
 * "not applicable until a long-term assessment exists" instead of issues.
 */
export type LongTermInputs = {
  /** Service life per line item in years; null/missing = not known */
  serviceLifeYears?: Record<number, number | null | undefined>;
  operationalEnergyKwhPerYear?: number | null;
  energyEmissionFactorKgPerKwh?: number | null;
};

export type CompletenessInput = {
  lines: LineResult[];
  lineFacts: LineFact[];
  /** null = no IFC model attached */
  elements: ElementFact[] | null;
  /** 'A1-A3' when the plan shows the product stage only */
  stageScope: 'A1-A3' | 'all';
  today: string;
  longTerm?: LongTermInputs | null;
  /** Smallest A1-A3 gap to another variant of the project (kg); issues that could close it are high. */
  comparisonGapKg?: number | null;
};

export type CompletenessSummary = {
  elements: { source: 'ifc' | 'boq'; total: number; assessed: number; pct: number };
  lines: { total: number; included: number; pct: number };
  unmatchedMaterials: number;
  missingQuantities: number;
  gwp: {
    basis: 'A1-A3';
    countedKg: number;
    verifiedKg: number;
    assumedKg: number;
    /** Sum of the ranges of uncounted parts with a known range */
    estimatedMissing: { lowKg: number; highKg: number; items: number };
    /** Uncounted parts whose contribution cannot be estimated */
    unknownItems: number;
    /** Share of the GWP that is counted [low, high] %; high is "at most" when unknownItems > 0; null when not meaningful */
    coveragePct: { low: number; high: number } | null;
  };
  stagesMissing: Stage[];
  byPriority: Record<Priority, number>;
  longTerm: { status: 'not_applicable' | 'complete' | 'incomplete'; note: string };
  /** false: the total must not be presented as a complete building total */
  complete: boolean;
  incompleteReasons: string[];
};

export type Assessment = { issues: Issue[]; summary: CompletenessSummary };

// ---------------------------------------------------------------------------
// Reference ranges
// ---------------------------------------------------------------------------

export function materialCategory(text: string): MaterialCategory | null {
  return MATERIAL_CATEGORIES.find((c) => c.match.test(text)) ?? null;
}

const minmax = (xs: number[]): [number, number] => [Math.min(...xs), Math.max(...xs)];

/**
 * Plausible A1-A3 range of a quantity of material from the reference categories. Unknown when the
 * material has no category, the category has no range, or the mass cannot be bounded.
 */
export function estimateRange(q: {
  material: string;
  quantity: number;
  unit: string;
  thicknessM?: number | null;
  densityKgM3?: number | null;
}): Impact {
  const cat = materialCategory(q.material);
  if (!cat) return { kind: 'unknown', reason: `no reference category for "${q.material}"` };
  if (!Number.isFinite(q.quantity) || q.quantity <= 0) return { kind: 'unknown', reason: 'no quantity' };
  const ref = `${REFERENCE_SOURCE}; ${cat.label}${cat.note ? ` (${cat.note})` : ''}`;
  if (q.unit === 'm2' && !(q.thicknessM && q.thicknessM > 0) && cat.kgCo2ePerM2) {
    const [lo, hi] = cat.kgCo2ePerM2;
    return { kind: 'range', lowKg: q.quantity * lo, highKg: q.quantity * hi, basis: `${q.quantity} m² × ${lo}–${hi} kg CO₂e/m²`, reference: ref };
  }
  if (!cat.kgCo2ePerKg) return { kind: 'unknown', reason: `no documented reference range for ${cat.label.toLowerCase()}` };
  const d = q.densityKgM3 && q.densityKgM3 > 0 ? ([q.densityKgM3, q.densityKgM3] as [number, number]) : cat.densityKgM3;
  const dText = q.densityKgM3 && q.densityKgM3 > 0 ? `${q.densityKgM3} kg/m³` : d ? `assumed ${d[0]}–${d[1]} kg/m³` : '';
  let mass: [number, number];
  let massText: string;
  switch (q.unit) {
    case 'kg':
      mass = [q.quantity, q.quantity];
      massText = `${q.quantity} kg`;
      break;
    case 't':
      mass = [q.quantity * 1000, q.quantity * 1000];
      massText = `${q.quantity} t`;
      break;
    case 'm3':
      if (!d) return { kind: 'unknown', reason: 'no density to estimate the mass' };
      mass = [q.quantity * d[0], q.quantity * d[1]];
      massText = `${q.quantity} m³ × ${dText}`;
      break;
    case 'm2':
      if (!(q.thicknessM && q.thicknessM > 0)) return { kind: 'unknown', reason: 'area without thickness: the mass cannot be bounded' };
      if (!d) return { kind: 'unknown', reason: 'no density to estimate the mass' };
      mass = [q.quantity * q.thicknessM * d[0], q.quantity * q.thicknessM * d[1]];
      massText = `${q.quantity} m² × ${q.thicknessM} m × ${dText}`;
      break;
    default:
      return { kind: 'unknown', reason: `a quantity in ${q.unit} cannot be turned into a mass` };
  }
  const [ilo, ihi] = cat.kgCo2ePerKg;
  const [lowKg, highKg] = minmax([mass[0] * ilo, mass[0] * ihi, mass[1] * ilo, mass[1] * ihi]);
  return { kind: 'range', lowKg, highKg, basis: `${massText} × ${ilo}–${ihi} kg CO₂e/kg`, reference: ref };
}

/** How far the total could move: for an uncounted part its largest magnitude, for a counted part the range width around it. */
export function swingOf(impact: Impact, countedKg: number | null): number | null {
  if (impact.kind === 'unknown') return null;
  if (countedKg === null) return Math.max(Math.abs(impact.lowKg), Math.abs(impact.highKg));
  return Math.max(Math.abs(impact.highKg - countedKg), Math.abs(countedKg - impact.lowKg));
}

// ---------------------------------------------------------------------------
// Priority
// ---------------------------------------------------------------------------

const maxP = (a: Priority, b: Priority): Priority => (PRIORITY_ORDER[a] >= PRIORITY_ORDER[b] ? a : b);

/**
 * Transparent priority rule:
 * 1. Unknown impact → high on structural elements and building-level gaps, medium otherwise. Never low.
 * 2. Could close the gap to another variant → high (it could change the comparison).
 * 3. Share of the counted total ≥ highShare → high, ≥ mediumShare → medium, else low.
 *    A zero counted total cannot be related to → high.
 * 4. Per-type minimum (MIN_PRIORITY) raises, never lowers.
 */
export function assignPriority(p: {
  code: IssueCode;
  swingKg: number | null;
  structural: boolean;
  countedTotalKg: number;
  comparisonGapKg?: number | null;
}): { priority: Priority; reason: string } {
  let priority: Priority;
  let reason: string;
  if (p.swingKg === null) {
    priority = p.structural ? PRIORITY_RULES.unknownStructural : PRIORITY_RULES.unknownOther;
    reason = `impact cannot be estimated${p.structural ? ' on a structural element or the whole building' : ''}; unknown is never low priority`;
  } else if (p.comparisonGapKg != null && p.comparisonGapKg > 0 && p.swingKg >= p.comparisonGapKg) {
    priority = 'high';
    reason = `could move the total by up to ${Math.round(p.swingKg)} kg, more than the ${Math.round(p.comparisonGapKg)} kg gap to another variant`;
  } else if (!(Math.abs(p.countedTotalKg) > 0)) {
    priority = 'high';
    reason = 'nothing is counted yet, so any missing part is significant';
  } else {
    const share = p.swingKg / Math.abs(p.countedTotalKg);
    const pctText = `${(share * 100).toFixed(1)} % of the counted total`;
    if (share >= PRIORITY_RULES.highShare) {
      priority = 'high';
      reason = `could change the total by up to ${pctText} (high from ${PRIORITY_RULES.highShare * 100} %)`;
    } else if (share >= PRIORITY_RULES.mediumShare) {
      priority = 'medium';
      reason = `could change the total by up to ${pctText} (medium from ${PRIORITY_RULES.mediumShare * 100} %)`;
    } else {
      priority = 'low';
      reason = `could change the total by up to ${pctText}`;
    }
  }
  const floor = MIN_PRIORITY[p.code];
  if (floor && PRIORITY_ORDER[floor] > PRIORITY_ORDER[priority]) {
    priority = floor;
    reason += `; at least ${floor} for this type of issue`;
  }
  // Rule 1 must survive any configuration: an unknown impact is never low.
  if (p.swingKg === null) priority = maxP(priority, 'medium');
  return { priority, reason };
}

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

const CATEGORY: Record<IssueCode, Issue['category']> = {
  element_not_in_boq: 'ifc',
  element_no_material: 'ifc',
  missing_quantity: 'ifc',
  missing_thickness: 'ifc',
  missing_density: 'lca',
  layers_missing: 'ifc',
  no_epd: 'lca',
  match_needs_review: 'lca',
  gwp_factor_missing: 'lca',
  gwp_factor_incompatible: 'lca',
  factor_uncertain: 'lca',
  service_life_missing: 'long_term',
  operational_energy_missing: 'long_term',
  energy_factor_missing: 'long_term',
  stages_missing: 'lca',
  possible_duplicate: 'consistency',
  quantity_mismatch_ifc: 'consistency',
  mixed_units: 'consistency',
};

type Draft = Omit<Issue, 'priority' | 'priorityReason' | 'category' | 'advice' | 'id'> & { structural: boolean; idKey: string };

const isStructural = (t: string | null | undefined) => !!t && STRUCTURAL_ELEMENT.test(t);

function lineScope(l: LineResult, layer?: LayerResult): Extract<IssueScope, { kind: 'line' }> {
  return {
    kind: 'line',
    lineItemId: l.lineItemId,
    rowIndex: l.rowIndex,
    material: layer ? layer.materialText : l.materialText,
    description: l.description,
    elementType: l.elementType,
    ...(layer ? { layerIndex: layer.layerIndex } : {}),
  };
}

/** Reasons why a counted value rests on assumptions (empty = verified). */
export function assumptionsOf(r: LineResult | LayerResult, today: string): string[] {
  const parts: (LineResult | LayerResult)[] = 'layers' in r && r.layers?.length ? r.layers : [r];
  const out = new Set<string>();
  for (const p of parts) {
    if (p.matchStatus !== 'confirmed') out.add('unconfirmed_match');
    if (p.epd) {
      for (const f of currentQualityFlags(p.epd.qualityFlags ?? [], p.epd.validUntil, today)) if (f in FACTOR_UNCERTAINTY) out.add(f);
    }
    if (p.conversion.note.includes('(from EPD)')) out.add('density_from_epd');
  }
  return [...out];
}

/** Issues of one calculated unit (a line without layers, or one layer of a layered line). */
function unitIssues(l: LineResult, u: LineResult | LayerResult, layer: LayerResult | undefined, today: string): Draft[] {
  const scope = lineScope(l, layer);
  const structural = isStructural(l.elementType);
  const key = layer ? `layer:${layer.layerId}` : `line:${l.lineItemId}`;
  const est = () =>
    estimateRange({ material: u.materialText, quantity: u.quantity, unit: u.unit, thicknessM: u.thicknessM, densityKgM3: u.densityKgM3 });
  const draft = (code: IssueCode, missingFields: string[], detail: string, impact: Impact = est(), counted = false): Draft => ({
    code,
    scope,
    missingFields,
    counted,
    impact,
    swingKg: swingOf(impact, counted ? u.a1a3 : null),
    detail,
    structural,
    idKey: key,
  });

  if (!Number.isFinite(u.quantity) || u.quantity <= 0) {
    return [draft('missing_quantity', ['quantity'], `quantity is ${u.quantity} ${u.unit}`, { kind: 'unknown', reason: 'no quantity' })];
  }
  if (u.included) {
    const reasons = assumptionsOf(u, today);
    if (!reasons.length || u.a1a3 === null) return [];
    const unc = Math.max(...reasons.map((r) => FACTOR_UNCERTAINTY[r] ?? 0));
    const lo = u.a1a3 * (1 - unc);
    const hi = u.a1a3 * (1 + unc);
    return [
      draft(
        'factor_uncertain',
        reasons,
        `counted, but rests on assumptions: ${reasons.join(', ')}`,
        { kind: 'range', lowKg: Math.min(lo, hi), highKg: Math.max(lo, hi), basis: `counted ${Math.round(u.a1a3)} kg × (1 ± ${unc})`, reference: 'lib/completeness/config.ts FACTOR_UNCERTAINTY' },
        true
      ),
    ];
  }
  const status = u.matchStatus;
  if (!u.epd || status === null || status === 'no_match' || status === 'rejected') {
    return [draft('no_epd', ['EPD'], status === 'rejected' ? 'match rejected, no EPD chosen' : status === null ? 'not matched yet' : 'no EPD found')];
  }
  const epd = u.epd;
  if (!(epd.declaredUnitAmount > 0)) return [draft('gwp_factor_incompatible', ['declared unit amount'], u.exclusionReason ?? 'EPD declared unit amount is not positive')];
  const density = u.densityKgM3 ?? epd.densityKgM3 ?? null;
  const conv = convert({ from: u.unit, to: epd.declaredUnit, densityKgM3: density, thicknessM: u.thicknessM });
  if (!conv.ok) {
    const missing = conv.missing.filter((m) => m !== 'unit');
    if (missing.length) {
      const code: IssueCode = missing.includes('thickness') ? 'missing_thickness' : 'missing_density';
      return [draft(code, missing, conv.note)];
    }
    return [draft('gwp_factor_incompatible', ['compatible declared unit'], conv.note)];
  }
  if ((epd.qualityFlags ?? []).includes('gwp_implausible') || /implausible/.test(u.exclusionReason ?? '')) {
    return [draft('gwp_factor_incompatible', ['plausible GWP factor'], u.exclusionReason ?? 'implausible GWP factor')];
  }
  if (!u.stages.some((s) => s.stage === 'A1-A3')) return [draft('gwp_factor_missing', ['A1-A3 GWP factor'], u.exclusionReason ?? 'EPD does not declare A1-A3')];
  if (status === 'needs_review' || status === 'auto') {
    // Calculated but not counted until a person confirms the match: the EPD result is the best estimate.
    const v = u.a1a3!;
    const unc = FACTOR_UNCERTAINTY.unconfirmed_match;
    const impact: Impact = { kind: 'range', lowKg: Math.min(v * (1 - unc), v * (1 + unc)), highKg: Math.max(v * (1 - unc), v * (1 + unc)), basis: `EPD result ${Math.round(v)} kg × (1 ± ${unc})`, reference: 'matched EPD (not confirmed)' };
    return [draft('match_needs_review', ['confirmed EPD match'], u.exclusionReason ?? 'match needs review', impact)];
  }
  return [draft('no_epd', ['EPD'], u.exclusionReason ?? 'excluded')];
}

function lineIssues(l: LineResult, fact: LineFact | undefined, today: string): Draft[] {
  const out: Draft[] = [];
  if (l.layers?.length) {
    for (const layer of l.layers) out.push(...unitIssues(l, layer, layer, today));
  } else {
    out.push(...unitIssues(l, l, undefined, today));
    if (fact?.buildUp) {
      const impact: Impact = { kind: 'unknown', reason: 'the row is calculated as one material although it names several layers' };
      out.push({
        code: 'layers_missing',
        scope: lineScope(l),
        missingFields: ['layers'],
        counted: l.included,
        impact,
        swingKg: null,
        detail: fact.proposedLayers ? `${fact.proposedLayers} proposed layers wait for confirmation` : 'build-up row (several thicknesses) not split into layers',
        structural: isStructural(l.elementType),
        idKey: `line:${l.lineItemId}`,
      });
    }
  }
  return out;
}

function elementIssues(els: ElementFact[]): Draft[] {
  const out: Draft[] = [];
  for (const e of els) {
    if (e.lineItemIds.length) continue;
    const scope: IssueScope = { kind: 'element', globalId: e.globalId, ifcType: e.ifcType, label: e.label };
    const material = e.materialNames[0] ?? null;
    const missingFields = ['bill-of-quantities line'];
    if (!material) missingFields.push('material');
    if (e.volumeM3 === null && e.areaM2 === null) missingFields.push('quantity');
    let impact: Impact;
    if (!material) impact = { kind: 'unknown', reason: 'the element has no material' };
    else if (e.materialNames.length > 1) impact = { kind: 'unknown', reason: `the element has ${e.materialNames.length} materials without a split` };
    else if (e.volumeM3 !== null && e.volumeM3 > 0) impact = estimateRange({ material, quantity: e.volumeM3, unit: 'm3' });
    else if (e.areaM2 !== null && e.areaM2 > 0) impact = estimateRange({ material, quantity: e.areaM2, unit: 'm2' });
    else impact = { kind: 'unknown', reason: 'the element has no volume or area' };
    out.push({
      code: material ? 'element_not_in_boq' : 'element_no_material',
      scope,
      missingFields,
      counted: false,
      impact,
      swingKg: swingOf(impact, null),
      detail: `${e.ifcType} in the IFC model has no line in the bill of quantities${material ? ` (material ${e.materialNames.join(', ')})` : ' and no material'}, so it is not counted`,
      structural: isStructural(e.ifcType),
      idKey: `element:${e.globalId}`,
    });
  }
  return out;
}

function consistencyIssues(lines: LineResult[], facts: Map<number, LineFact>, els: ElementFact[] | null): Draft[] {
  const out: Draft[] = [];
  // Possible duplicates: same element GlobalId, description, material, quantity, unit and thickness on
  // several rows. The description is part of the key because it names the layer ("sloj 1" / "sloj 3"):
  // plaster on both faces of a wall is two layers, not a duplicate.
  const groups = new Map<string, LineResult[]>();
  for (const l of lines) {
    const g = facts.get(l.lineItemId)?.ifcGlobalId;
    if (!g) continue;
    const k = [g, l.description.trim().toLowerCase(), l.materialText.trim().toLowerCase(), l.quantity, l.unit, l.thicknessM ?? ''].join('|');
    groups.set(k, [...(groups.get(k) ?? []), l]);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    for (const dup of g.slice(1)) {
      const impact: Impact =
        dup.included && dup.a1a3 !== null
          ? { kind: 'range', lowKg: Math.min(0, dup.a1a3), highKg: Math.max(0, dup.a1a3), basis: `counted ${Math.round(dup.a1a3)} kg may be counted twice`, reference: 'calculated line result' }
          : estimateRange({ material: dup.materialText, quantity: dup.quantity, unit: dup.unit, thicknessM: dup.thicknessM, densityKgM3: dup.densityKgM3 });
      out.push({
        code: 'possible_duplicate',
        scope: lineScope(dup),
        missingFields: ['confirmation that the row is not a duplicate'],
        counted: dup.included,
        impact,
        swingKg: swingOf(impact, null),
        detail: `same element, material, quantity and unit as row ${g[0].rowIndex}`,
        structural: isStructural(dup.elementType),
        idKey: `line:${dup.lineItemId}`,
      });
    }
  }

  // BOQ volume per element vs the IFC element volume (only when every row of the element is in m³).
  if (els) {
    const byGuid = new Map<string, LineResult[]>();
    for (const l of lines) {
      const g = facts.get(l.lineItemId)?.ifcGlobalId;
      if (g) byGuid.set(g, [...(byGuid.get(g) ?? []), l]);
    }
    for (const e of els) {
      const ls = byGuid.get(e.globalId);
      if (!ls?.length || !(e.volumeM3 && e.volumeM3 > 0) || ls.some((l) => l.unit !== 'm3')) continue;
      const boq = ls.reduce((a, l) => a + l.quantity, 0);
      const diff = (boq - e.volumeM3) / e.volumeM3;
      if (Math.abs(diff) <= CONSISTENCY.ifcVolumeTolerance) continue;
      const counted = ls.filter((l) => l.included && l.a1a3 !== null).reduce((a, l) => a + l.a1a3!, 0);
      const rel = Math.abs(boq - e.volumeM3) / boq;
      const impact: Impact = counted
        ? { kind: 'range', lowKg: counted * (1 - rel), highKg: counted * (1 + rel), basis: `counted ${Math.round(counted)} kg × (1 ± ${rel.toFixed(2)})`, reference: 'IFC base quantities vs bill of quantities' }
        : { kind: 'unknown', reason: 'the rows of this element are not counted yet' };
      out.push({
        code: 'quantity_mismatch_ifc',
        scope: { kind: 'element', globalId: e.globalId, ifcType: e.ifcType, label: e.label },
        missingFields: ['consistent quantity'],
        counted: counted !== 0,
        impact,
        swingKg: impact.kind === 'range' ? Math.abs(counted * rel) : null,
        detail: `bill of quantities ${boq.toFixed(3)} m³ vs IFC volume ${e.volumeM3.toFixed(3)} m³ (${(diff * 100).toFixed(0)} %)`,
        structural: isStructural(e.ifcType),
        idKey: `element:${e.globalId}`,
      });
    }
  }

  // The same material quantified in different units.
  const units = new Map<string, { units: Set<string>; first: LineResult }>();
  for (const l of lines) {
    const k = l.materialText.trim().toLowerCase();
    const cur = units.get(k) ?? { units: new Set<string>(), first: l };
    cur.units.add(l.unit);
    units.set(k, cur);
  }
  for (const [, v] of units) {
    if (v.units.size < 2) continue;
    out.push({
      code: 'mixed_units',
      scope: lineScope(v.first),
      missingFields: ['consistent unit'],
      counted: false,
      impact: { kind: 'unknown', reason: 'rows of the same material use different units' },
      swingKg: null,
      detail: `"${v.first.materialText}" is quantified in ${[...v.units].join(', ')}`,
      structural: false,
      idKey: `material:${v.first.lineItemId}`,
    });
  }
  return out;
}

function longTermIssues(lines: LineResult[], lt: LongTermInputs): Draft[] {
  const out: Draft[] = [];
  const building = (code: IssueCode, field: string, detail: string): Draft => ({
    code,
    scope: { kind: 'building' },
    missingFields: [field],
    counted: false,
    impact: { kind: 'unknown', reason: 'not provided; the app never invents it' },
    swingKg: null,
    detail,
    structural: true,
    idKey: 'building',
  });
  if (lt.operationalEnergyKwhPerYear == null) out.push(building('operational_energy_missing', 'operational energy (kWh/year)', 'no operational energy use for the long-term assessment'));
  if (lt.energyEmissionFactorKgPerKwh == null) out.push(building('energy_factor_missing', 'energy emission factor (kg CO₂e/kWh)', 'no emission factor for the energy supply'));
  const sl = lt.serviceLifeYears ?? {};
  for (const l of lines) {
    const v = sl[l.lineItemId];
    if (v != null && v > 0) continue;
    out.push({
      code: 'service_life_missing',
      scope: lineScope(l),
      missingFields: ['service life (years)'],
      counted: l.included,
      impact: { kind: 'unknown', reason: 'replacements over the study period cannot be counted without a service life' },
      swingKg: null,
      detail: 'no service life, so replacements (B4) cannot be calculated',
      structural: isStructural(l.elementType),
      idKey: `line:${l.lineItemId}`,
    });
  }
  return out;
}

const PRIORITY_RANK = (i: Issue) => PRIORITY_ORDER[i.priority];

/** Detects every issue and builds the completeness summary. */
export function assessCompleteness(input: CompletenessInput): Assessment {
  const facts = new Map(input.lineFacts.map((f) => [f.lineItemId, f]));
  const included = input.lines.filter((l) => l.included);
  const countedKg = included.reduce((a, l) => a + (l.a1a3 ?? 0), 0);

  const drafts: Draft[] = [
    ...input.lines.flatMap((l) => lineIssues(l, facts.get(l.lineItemId), input.today)),
    ...(input.elements ? elementIssues(input.elements) : []),
    ...consistencyIssues(input.lines, facts, input.elements),
    ...(input.longTerm ? longTermIssues(input.lines, input.longTerm) : []),
  ];

  const stagesMissing: Stage[] =
    input.stageScope === 'all'
      ? TOTAL_STAGES.filter((s) => included.length === 0 || included.some((l) => !l.declaredStages.includes(s)))
      : [];
  if (stagesMissing.length && included.length) {
    drafts.push({
      code: 'stages_missing',
      scope: { kind: 'building' },
      missingFields: stagesMissing,
      counted: false,
      impact: { kind: 'unknown', reason: 'stages not declared by the EPDs are "not declared", not zero' },
      swingKg: null,
      detail: `not declared by every counted line: ${stagesMissing.join(', ')}`,
      structural: true,
      idKey: 'building',
    });
  }

  const issues: Issue[] = drafts.map(({ structural, idKey, ...d }) => {
    const { priority, reason } = assignPriority({ code: d.code, swingKg: d.swingKg, structural, countedTotalKg: countedKg, comparisonGapKg: input.comparisonGapKg });
    return { ...d, id: `${d.code}:${idKey}`, category: CATEGORY[d.code], priority, priorityReason: reason, advice: adviceFor(d.code, d.missingFields) };
  });
  issues.sort((a, b) => PRIORITY_RANK(b) - PRIORITY_RANK(a) || (b.swingKg ?? Infinity) - (a.swingKg ?? Infinity) || a.id.localeCompare(b.id));

  return { issues, summary: summarize(input, issues, countedKg, stagesMissing) };
}

function summarize(input: CompletenessInput, issues: Issue[], countedKg: number, stagesMissing: Stage[]): CompletenessSummary {
  const lines = input.lines;
  const included = lines.filter((l) => l.included);
  const includedIds = new Set(included.map((l) => l.lineItemId));

  const elements = input.elements?.length
    ? {
        source: 'ifc' as const,
        total: input.elements.length,
        assessed: input.elements.filter((e) => e.lineItemIds.length > 0 && e.lineItemIds.every((id) => includedIds.has(id))).length,
      }
    : { source: 'boq' as const, total: lines.length, assessed: included.length };

  const verifiedKg = included.filter((l) => assumptionsOf(l, input.today).length === 0).reduce((a, l) => a + (l.a1a3 ?? 0), 0);

  // Uncounted parts, one per line/element (the first issue of each, avoiding double counting).
  const uncounted = new Map<string, Issue>();
  for (const i of issues) {
    if (i.counted || i.scope.kind === 'building' || i.category === 'consistency' || i.category === 'long_term') continue;
    const k = i.scope.kind === 'line' ? `line:${i.scope.lineItemId}:${i.scope.layerIndex ?? ''}` : `element:${i.scope.globalId}`;
    if (!uncounted.has(k)) uncounted.set(k, i);
  }
  let lowKg = 0;
  let highKg = 0;
  let items = 0;
  let unknownItems = 0;
  for (const i of uncounted.values()) {
    if (i.impact.kind === 'range') {
      lowKg += i.impact.lowKg;
      highKg += i.impact.highKg;
      items++;
    } else unknownItems++;
  }
  const coveragePct =
    countedKg > 0 ? { low: (countedKg / (countedKg + Math.max(0, highKg))) * 100, high: (countedKg / (countedKg + Math.max(0, lowKg))) * 100 } : null;

  const unmatched = new Set(issues.filter((i) => i.code === 'no_epd' && i.scope.kind === 'line').map((i) => (i.scope as { material: string }).material.trim().toLowerCase()));
  const missingQuantities = issues.filter((i) => i.missingFields.includes('quantity')).length;
  const byPriority: Record<Priority, number> = { high: 0, medium: 0, low: 0 };
  for (const i of issues) byPriority[i.priority]++;

  const longTerm: CompletenessSummary['longTerm'] = !input.longTerm
    ? { status: 'not_applicable', note: 'Not applicable until a long-term (whole-life) assessment exists: service life, replacements and operational energy are not assessed.' }
    : issues.some((i) => i.category === 'long_term')
      ? { status: 'incomplete', note: 'Long-term inputs are missing; cumulative GWP and the break-even year are not reliable yet.' }
      : { status: 'complete', note: 'All long-term inputs are present.' };

  const reasons: string[] = [];
  const notCounted = lines.length - included.length;
  if (notCounted) reasons.push(`${notCounted} of ${lines.length} material lines are not counted`);
  const missingEls = issues.filter((i) => i.code === 'element_not_in_boq' || i.code === 'element_no_material').length;
  if (missingEls) reasons.push(`${missingEls} IFC elements have no line in the bill of quantities`);
  if (input.stageScope === 'A1-A3') reasons.push('only the product stage (A1–A3) is shown');
  else if (stagesMissing.length) reasons.push(`stages not declared everywhere: ${stagesMissing.join(', ')}`);
  if (byPriority.high) reasons.push(`${byPriority.high} high-priority data gaps`);

  return {
    elements: { ...elements, pct: elements.total ? (elements.assessed / elements.total) * 100 : 0 },
    lines: { total: lines.length, included: included.length, pct: lines.length ? (included.length / lines.length) * 100 : 0 },
    unmatchedMaterials: unmatched.size,
    missingQuantities,
    gwp: { basis: 'A1-A3', countedKg, verifiedKg, assumedKg: countedKg - verifiedKg, estimatedMissing: { lowKg, highKg, items }, unknownItems, coveragePct },
    stagesMissing,
    byPriority,
    longTerm,
    complete: notCounted === 0 && missingEls === 0 && byPriority.high === 0 && (input.stageScope === 'A1-A3' || stagesMissing.length === 0),
    incompleteReasons: reasons,
  };
}
