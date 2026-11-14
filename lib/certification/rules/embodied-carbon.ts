/**
 * Embodied-carbon evaluators for LEED v5 MRp2 (Quantify and Assess Embodied Carbon) and
 * MRc2 (Reduce Embodied Carbon). Pure, no I/O.
 *
 * All carbon numbers come from the existing calculation engine (lib/calc/engine.ts LineResult);
 * nothing is recalculated here. Lines without GWP data are never treated as zero: they make the
 * assessment incomplete. Material classification reuses the screening categories of the
 * missing-data module (lib/completeness) and is a heuristic that an expert has to confirm.
 */
import type { LineResult, VariantResult } from '@/lib/calc/engine';
import { materialCategory } from '@/lib/completeness/detect';
import { currentQualityFlags } from '@/lib/epd/quality';
import type { EvaluatorResult, RequirementResult } from '../types';
import { MRC2_REQUIREMENTS, MRP2_REQUIREMENTS } from './requirements';

// ---------------------------------------------------------------------------
// Scope and material classification
// ---------------------------------------------------------------------------

/** MRp2 scope: structure and enclosure (hardscape is not in building models; the user confirms it). */
export type ScopePart = 'structure' | 'enclosure' | 'structure_or_enclosure' | 'out_of_scope' | 'unclassified';

const STRUCTURE = /^ifc(footing|pile|slab|column|beam|member|stair|stairflight|ramp|rampflight|plate)$/i;
const ENCLOSURE = /^ifc(window|door|curtainwall|covering)$/i;
const BOTH = /^ifc(wall|wallstandardcase|roof)$/i;
const OUT = /^ifc(furnishingelement|furniture|flow|distribution|pipe|duct|cable|sanitary|lightfixture|energyconversion|space|opening|buildingelementproxy)/i;

/** Classifies a line by its IFC class. Interior walls cannot be told apart without IsExternal/LoadBearing, so walls count as "structure or enclosure". */
export function scopeOf(elementType: string | null | undefined): ScopePart {
  const t = (elementType ?? '').trim();
  if (!t) return 'unclassified';
  if (STRUCTURE.test(t)) return 'structure';
  if (ENCLOSURE.test(t)) return 'enclosure';
  if (BOTH.test(t)) return 'structure_or_enclosure';
  if (OUT.test(t)) return 'out_of_scope';
  return 'unclassified';
}
export const inScope = (p: ScopePart) => p !== 'out_of_scope';

/** Material categories the MRp2 prerequisite names (where present in the project). */
export const LEED_MATERIAL_CATEGORIES = [
  { key: 'asphalt', label: 'Asphalt' },
  { key: 'concrete', label: 'Concrete' },
  { key: 'masonry', label: 'Masonry' },
  { key: 'structural_steel', label: 'Structural steel' },
  { key: 'insulation', label: 'Insulation' },
  { key: 'aluminium', label: 'Aluminium extrusions' },
  { key: 'wood', label: 'Structural wood and composites' },
  { key: 'cladding', label: 'Cladding' },
  { key: 'glass', label: 'Glass' },
] as const;
export type LeedMaterialKey = (typeof LEED_MATERIAL_CATEGORIES)[number]['key'];

const CLADDING = /obloga|cladding|verkleidung|fasadn/i;
const ASPHALT = /asfalt|asphalt/i;
const FROM_SCREENING: Record<string, LeedMaterialKey> = {
  concrete: 'concrete',
  brick: 'masonry',
  steel: 'structural_steel',
  rebar: 'structural_steel',
  eps: 'insulation',
  xps: 'insulation',
  mineral_wool: 'insulation',
  wood_fibre: 'insulation',
  aluminium: 'aluminium',
  timber: 'wood',
  glazing: 'glass',
};

/** LEED material category of a material text, or null when it is not one of the named categories. */
export function leedMaterialCategory(materialText: string): LeedMaterialKey | null {
  if (ASPHALT.test(materialText)) return 'asphalt';
  if (CLADDING.test(materialText)) return 'cladding';
  const c = materialCategory(materialText);
  return c ? (FROM_SCREENING[c.key] ?? null) : null;
}

const labelOf = (k: LeedMaterialKey) => LEED_MATERIAL_CATEGORIES.find((c) => c.key === k)!.label;

// ---------------------------------------------------------------------------
// Hotspots
// ---------------------------------------------------------------------------

export type Hotspot = {
  key: string;
  label: string;
  /** LEED category, or null when the material is not one of the named categories */
  leedCategory: LeedMaterialKey | null;
  materials: string[];
  lines: number;
  lineItemIds: number[];
  /** quantity per unit as calculated */
  quantities: { unit: string; quantity: number }[];
  a1a3Kg: number;
  sharePct: number;
  epds: { productName: string; sourceUrl: string | null; documentCode: string | null }[];
};

/**
 * Groups the counted in-scope lines by LEED material category (other materials by their text)
 * and returns the groups sorted by A1–A3, largest first.
 */
export function embodiedHotspots(lines: LineResult[]): Hotspot[] {
  const counted = lines.filter((l) => l.included && l.a1a3 !== null && inScope(scopeOf(l.elementType)));
  const total = counted.reduce((a, l) => a + (l.a1a3 ?? 0), 0);
  const groups = new Map<string, Hotspot>();
  for (const l of counted) {
    const cat = leedMaterialCategory(l.materialText);
    const key = cat ?? `material:${l.materialText}`;
    const g =
      groups.get(key) ??
      ({ key, label: cat ? labelOf(cat) : l.materialText, leedCategory: cat, materials: [], lines: 0, lineItemIds: [], quantities: [], a1a3Kg: 0, sharePct: 0, epds: [] } as Hotspot);
    if (!g.materials.includes(l.materialText)) g.materials.push(l.materialText);
    g.lines += 1;
    g.lineItemIds.push(l.lineItemId);
    const q = g.quantities.find((x) => x.unit === l.unit);
    if (q) q.quantity += l.quantity;
    else g.quantities.push({ unit: l.unit, quantity: l.quantity });
    g.a1a3Kg += l.a1a3 ?? 0;
    const e = l.epd;
    if (e && !g.epds.some((x) => x.productName === e.productName && x.documentCode === (e.documentCode ?? null)))
      g.epds.push({ productName: e.productName, sourceUrl: e.sourceUrl ?? null, documentCode: e.documentCode ?? null });
    groups.set(key, g);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, sharePct: total > 0 ? (g.a1a3Kg / total) * 100 : 0 }))
    .sort((a, b) => b.a1a3Kg - a.a1a3Kg || a.label.localeCompare(b.label));
}

// ---------------------------------------------------------------------------
// MRp2
// ---------------------------------------------------------------------------

/** Answers the user gives on the MRp2 page (stored in criterion_assessments.data). */
export type Mrp2Data = {
  /** "The model and BOQ cover the full structure and enclosure of the LEED project" */
  scopeConfirmed?: boolean;
  /** Hardscape and ancillary structures (e.g. parking) */
  hardscape?: 'none_in_project' | 'included' | 'not_included';
  scopeNote?: string;
  /** Strategy narrative per hotspot key */
  strategies?: Record<string, string>;
};

export type ProposedDesign = { variantId: number; variantName: string; result: VariantResult } | null;

const req = (id: string): Pick<RequirementResult, 'id' | 'label' | 'mode'> => {
  const d = [...MRP2_REQUIREMENTS, ...MRC2_REQUIREMENTS].find((r) => r.id === id)!;
  return { id: d.id, label: d.label, mode: d.mode };
};
const kgT = (kg: number) => `${(kg / 1000).toFixed(1)} t CO₂e`;

export function evaluateMrp2(design: ProposedDesign, data: Mrp2Data, today: string): EvaluatorResult {
  const limitations = [
    'Scope is classified from IFC classes; interior partitions cannot be told apart from enclosure walls without IsExternal/LoadBearing data, so all walls are counted.',
    'Material categories are detected from material names (Slovenian, German and English keywords); an expert should confirm the classification.',
    'Importing a model does not prove that the whole LEED project scope is covered.',
  ];
  if (!design) {
    return {
      requirements: MRP2_REQUIREMENTS.map((r) => ({ ...req(r.id), outcome: 'missing' as const, detail: 'Choose the design variant to assess on the certification page.' })),
      ruleGrantedPoints: null,
      facts: {},
      expertReview: [],
      limitations,
    };
  }
  const lines = design.result.lines;
  const scoped = lines.filter((l) => inScope(scopeOf(l.elementType)));
  const counted = scoped.filter((l) => l.included);
  const notCounted = scoped.filter((l) => !l.included);
  const noQuantity = scoped.filter((l) => !(l.quantity > 0));
  const unitProblems = scoped.filter((l) => l.epd && !l.conversion.ok);
  const unclassified = lines.filter((l) => scopeOf(l.elementType) === 'unclassified').length;
  const hotspots = embodiedHotspots(lines);
  const top3 = hotspots.slice(0, 3);
  const total = counted.reduce((a, l) => a + (l.a1a3 ?? 0), 0);

  // Categories present in the project, and whether every line of each one is counted.
  const categories = LEED_MATERIAL_CATEGORIES.map((c) => {
    const ls = scoped.filter((l) => leedMaterialCategory(l.materialText) === c.key);
    return { key: c.key, label: c.label, present: ls.length > 0, lines: ls.length, counted: ls.filter((l) => l.included).length };
  });
  const uncovered = categories.filter((c) => c.present && c.counted < c.lines);

  const expiredOrGeneric = counted.filter((l) => {
    const flags = currentQualityFlags(l.epd?.qualityFlags ?? [], l.epd?.validUntil ?? null, today);
    return flags.includes('expired') || flags.includes('generic_dataset');
  });

  const strategies = data.strategies ?? {};
  const missingStrategies = top3.filter((h) => !(strategies[h.key] ?? '').trim());

  const requirements: RequirementResult[] = [
    {
      ...req('MRp2-quantities'),
      outcome: scoped.length === 0 ? 'missing' : noQuantity.length ? 'missing' : 'pass',
      detail: scoped.length === 0 ? 'No material lines in the structure or enclosure scope.' : noQuantity.length ? `${noQuantity.length} lines in scope have no quantity.` : `${scoped.length} material lines in scope have quantities (variant “${design.variantName}”).`,
    },
    {
      ...req('MRp2-gwp'),
      outcome: notCounted.length ? 'missing' : 'pass',
      detail: notCounted.length
        ? `${notCounted.length} of ${scoped.length} lines in scope have no usable A1–A3 value yet (no EPD, needs review or not convertible). They are not counted as zero.`
        : `All ${scoped.length} lines in scope have A1–A3 values: ${kgT(total)}.`,
    },
    {
      ...req('MRp2-units'),
      outcome: unitProblems.length ? 'missing' : 'pass',
      detail: unitProblems.length ? `${unitProblems.length} lines cannot be converted to the EPD's declared unit (e.g. ${unitProblems[0].materialText}).` : 'Every matched EPD declared unit is compatible with the quantity.',
    },
    {
      ...req('MRp2-categories'),
      outcome: uncovered.length ? 'missing' : 'pass',
      detail: uncovered.length
        ? `Not fully covered: ${uncovered.map((c) => `${c.label} (${c.counted}/${c.lines} lines)`).join(', ')}.`
        : `Categories found and covered: ${categories.filter((c) => c.present).map((c) => c.label).join(', ') || 'none detected'}.`,
      needsExpertReview: true,
    },
    {
      ...req('MRp2-scope'),
      outcome: !data.scopeConfirmed || !data.hardscape ? 'missing' : data.hardscape === 'not_included' ? 'missing' : 'pass',
      detail: !data.scopeConfirmed
        ? 'Confirm that the model and bill of quantities cover the full structure and enclosure of the LEED project.'
        : !data.hardscape
          ? 'State whether the project has hardscape or ancillary structures (e.g. parking) and whether they are included.'
          : data.hardscape === 'not_included'
            ? 'Hardscape or ancillary structures exist but are not included in the quantities yet.'
            : `Scope confirmed; hardscape: ${data.hardscape === 'none_in_project' ? 'none in project' : 'included'}.${unclassified ? ` ${unclassified} lines have no IFC class and were counted as in scope.` : ''}`,
      needsExpertReview: true,
    },
    {
      ...req('MRp2-hotspots'),
      outcome: top3.length === 0 ? 'missing' : 'pass',
      detail: top3.length ? `Top sources: ${top3.map((h) => `${h.label} ${h.sharePct.toFixed(0)}%`).join(', ')}.` : 'No counted lines yet, so no hotspots.',
    },
    {
      ...req('MRp2-strategies'),
      outcome: top3.length === 0 || missingStrategies.length ? 'missing' : 'pass',
      detail:
        top3.length === 0
          ? 'Hotspots are needed first.'
          : missingStrategies.length
            ? `Describe the strategies considered for: ${missingStrategies.map((h) => h.label).join(', ')}.`
            : 'Strategies are described for all three hotspots.',
    },
  ];

  const expertReview = [
    'Confirm that the quantities cover the full LEED project scope (structure, enclosure, hardscape and ancillary structures).',
    'Confirm the material category classification and that the GWP data sources are acceptable for MRp2.',
  ];
  if (expiredOrGeneric.length) expertReview.push(`${expiredOrGeneric.length} counted lines use expired or generic EPD data; check whether that is acceptable.`);

  return {
    requirements,
    ruleGrantedPoints: null,
    facts: {
      variantId: design.variantId,
      variantName: design.variantName,
      totalA1a3Kg: total,
      linesInScope: scoped.length,
      linesCounted: counted.length,
      categories,
      hotspots: top3,
      allGroups: hotspots.length,
      expiredOrGenericLines: expiredOrGeneric.map((l) => l.lineItemId),
    },
    expertReview,
    limitations,
  };
}

// ---------------------------------------------------------------------------
// MRc2
// ---------------------------------------------------------------------------

/**
 * Whole-building LCA pathway point bands (LEED v5 BD+C, MRc2 Option 1): meeting the baseline
 * earns 2 points, then 3/4/5/6 at a 10/20/30/40 % reduction. Shown as indicative only: this app's
 * comparison is not a compliant whole-building LCA (see `limitations`).
 */
export const WBLCA_BANDS = [
  { minReductionPct: 0, points: 2 },
  { minReductionPct: 10, points: 3 },
  { minReductionPct: 20, points: 4 },
  { minReductionPct: 30, points: 5 },
  { minReductionPct: 40, points: 6 },
] as const;
/** Platinum requires at least this MRc2 reduction (LEED v5 BD+C Appendix I). */
export const PLATINUM_EMBODIED_REDUCTION_PCT = 20;

export function wblcaBand(reductionPct: number): number | null {
  const band = [...WBLCA_BANDS].reverse().find((b) => reductionPct >= b.minReductionPct);
  return band ? band.points : null;
}

export type Mrc2Data = { notes?: string };

export type Comparison = {
  baselineKg: number;
  proposedKg: number;
  reductionKg: number;
  reductionPct: number | null;
  /** stage basis of the comparison */
  basis: 'A1-A3' | 'A-C declared';
};

function compareScenarios(baseline: VariantResult, proposed: VariantResult, allStages: boolean): Comparison {
  const sum = (r: VariantResult) =>
    r.lines.filter((l) => l.included && inScope(scopeOf(l.elementType))).reduce((a, l) => a + ((allStages ? l.aToC : l.a1a3) ?? 0), 0);
  const b = sum(baseline);
  const p = sum(proposed);
  return { baselineKg: b, proposedKg: p, reductionKg: b - p, reductionPct: b > 0 ? ((b - p) / b) * 100 : null, basis: allStages ? 'A-C declared' : 'A1-A3' };
}

const incompleteLines = (r: VariantResult) => r.lines.filter((l) => inScope(scopeOf(l.elementType)) && !l.included).length;
const standardsOf = (r: VariantResult) =>
  new Set(r.lines.filter((l) => l.included && l.epd).map((l) => ((l.epd!.qualityFlags ?? []).includes('en15804_a1') ? 'EN 15804+A1' : 'EN 15804+A2 or unknown')));

/**
 * MRc2 readiness. `pathwayEvidence`: requirement ids with a submitted (non-rejected) document;
 * `pathwaySelected`: whether the team chose a pathway on the criterion.
 */
export function evaluateMrc2(opts: {
  baseline: ProposedDesign;
  proposed: ProposedDesign;
  allStages: boolean;
  pathwaySelected: boolean;
  evidenceFor: (requirementId: string) => 'accepted' | 'submitted' | null;
}): EvaluatorResult {
  const { baseline, proposed } = opts;
  const limitations = [
    'CarbonArchitect compares the EPD-declared stages of two variants; it is not a compliant whole-building LCA (no reference service life, no additional impact categories, stages limited to what the EPDs declare).',
    'Whole-building LCA point bands are shown as an indication only; no points are counted from them.',
    'EPD-analysis pathways need industry-average benchmarks per material category (e.g. CLF Material Baselines), which are not in the app.',
  ];
  const manual = (id: string): RequirementResult => {
    const ev = opts.evidenceFor(id);
    return {
      ...req(id),
      outcome: ev === 'accepted' ? 'pass' : ev === 'submitted' ? 'pending' : 'missing',
      detail: ev === 'accepted' ? 'Evidence accepted by a reviewer.' : ev === 'submitted' ? 'Evidence submitted; waiting for review.' : 'Upload the supporting document.',
      needsExpertReview: true,
    };
  };
  const reqs: RequirementResult[] = [
    { ...req('MRc2-pathway'), outcome: opts.pathwaySelected ? 'pass' : 'missing', detail: opts.pathwaySelected ? 'Pathway selected.' : 'Select the pathway(s) the project pursues.' },
    {
      ...req('MRc2-baseline'),
      outcome: baseline ? 'pass' : 'missing',
      detail: baseline ? `Baseline: variant “${baseline.variantName}”.` : 'Choose a baseline variant (the reference design) on the certification page.',
      needsExpertReview: true,
    },
  ];
  let comparison: Comparison | null = null;
  let indicativePoints: number | null = null;
  if (!proposed) {
    reqs.push({ ...req('MRc2-proposed'), outcome: 'missing', detail: 'Choose the design variant to assess.' });
  } else {
    const inc = incompleteLines(proposed.result);
    reqs.push({
      ...req('MRc2-proposed'),
      outcome: inc ? 'missing' : 'pass',
      detail: inc ? `${inc} lines in scope of “${proposed.variantName}” have no usable GWP value yet.` : `“${proposed.variantName}” is fully calculated for the scope.`,
    });
  }
  if (baseline && proposed && baseline.variantId === proposed.variantId) {
    reqs.push({ ...req('MRc2-reduction'), outcome: 'fail', detail: 'Baseline and proposed design are the same variant; choose a different baseline.' });
  } else if (baseline && proposed) {
    comparison = compareScenarios(baseline.result, proposed.result, opts.allStages);
    const incB = incompleteLines(baseline.result);
    const incP = incompleteLines(proposed.result);
    const mixed = new Set([...standardsOf(baseline.result), ...standardsOf(proposed.result)]).size > 1;
    if (comparison.reductionPct !== null) indicativePoints = comparison.reductionPct >= 0 ? wblcaBand(comparison.reductionPct) : null;
    reqs.push({
      ...req('MRc2-reduction'),
      outcome: incB || incP || comparison.reductionPct === null ? 'missing' : 'pass',
      detail:
        incB || incP
          ? `The comparison is not reliable yet: ${incB} baseline and ${incP} proposed lines in scope are not counted.`
          : comparison.reductionPct === null
            ? 'The baseline has no counted carbon.'
            : `${comparison.reductionPct.toFixed(1)}% ${comparison.reductionPct >= 0 ? 'lower' : 'higher'} than the baseline on ${comparison.basis} (${kgT(comparison.baselineKg)} → ${kgT(comparison.proposedKg)}).${mixed ? ' The two variants mix EN 15804+A1 and +A2 EPDs, which are not directly comparable.' : ''}`,
      needsExpertReview: true,
    });
  } else {
    reqs.push({ ...req('MRc2-reduction'), outcome: 'missing', detail: 'A baseline and a proposed design are needed.' });
  }
  reqs.push(manual('MRc2-method'), manual('MRc2-epd'));
  return {
    requirements: reqs,
    ruleGrantedPoints: null,
    facts: {
      comparison,
      indicativeWblcaPoints: indicativePoints,
      wblcaBands: WBLCA_BANDS,
      platinumThresholdPct: PLATINUM_EMBODIED_REDUCTION_PCT,
      meetsPlatinumReduction: comparison?.reductionPct != null ? comparison.reductionPct >= PLATINUM_EMBODIED_REDUCTION_PCT : null,
    },
    expertReview: [
      'Confirm that the baseline is an acceptable reference design for the chosen pathway.',
      'A compliant LCA (stages A–C, required impact categories, same service life for baseline and proposed) is needed before points can be claimed.',
    ],
    limitations,
  };
}
