/**
 * Whole-life carbon over time (issue #16). Pure functions, no I/O; safe to run in the browser so
 * the curves recalculate as soon as an assumption changes.
 *
 *   cumulative(y) = initial embodied (A1–A5, year 0)
 *                 + y × annual operational (B6, constant)
 *                 + replacements in years 1..y (B4: component A1–A5 + C1–C4 at each end of service life)
 *                 + end of life of the original components (C1–C4) in the last year of the study period
 *
 * Module D is reported separately and never added. Maintenance (B2), B1, B3, B5 and B7 are not
 * modelled and are listed as excluded. A value that is not known stays null; it is never zero.
 */
import type { LineResult, Stage } from './engine';
import {
  SERVICE_LIFE_CATEGORIES,
  STRUCTURE_CATEGORY,
  carrierDef,
  type EndUse,
  type EnergyCarrier,
  type ServiceLifeCategory,
} from './wholelife-config';

export const WHOLE_LIFE_VERSION = 'wlc/v1';

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

export type EnergyInput = {
  endUse: EndUse;
  carrier: EnergyCarrier;
  /** Delivered energy, kWh per year */
  kwhPerYear: number;
  /** User factor in kg CO₂e/kWh; overrides the configured default when set */
  factorKgPerKwh?: number | null;
};

export type Component = {
  /** Category + material, so identical materials in one category are replaced together */
  key: string;
  label: string;
  categoryKey: string;
  categoryLabel: string;
  /** Effective service life (after overrides); null = never replaced */
  serviceLifeYears: number | null;
  serviceLifeSource: string;
  /** A1–A3 + declared A4 + A5 */
  initialKg: number;
  /** Declared C1–C4, null when the EPDs declare none of them */
  endOfLifeKg: number | null;
  lines: number;
};

export type WholeLifeInput = {
  id: number;
  name: string;
  components: Component[];
  /** Declared module D of the included lines (reported separately, never added) */
  moduleDKg: number;
  /** Stages declared on at least one included line */
  declaredStages: Stage[];
  excludedLines: number;
  linesTotal: number;
  energy: EnergyInput[];
};

/** The parts of an engine result the whole-life calculation needs (a VariantResult fits). */
export type WlLine = Pick<LineResult, 'included' | 'materialText' | 'elementType' | 'stages'>;
export type WlResult = { lines: WlLine[]; excluded: unknown[]; totals: { D: number } };

/** Trims an engine result to what the whole-life page needs (sent to the browser). */
export function trimResult(r: WlResult): WlResult {
  return {
    lines: r.lines.filter((l) => l.included).map((l) => ({ included: true, materialText: l.materialText, elementType: l.elementType, stages: l.stages })),
    excluded: r.excluded.map(() => null),
    totals: { D: r.totals.D },
  };
}

/** Category of a line from its IFC class and material text (first match in config order wins). */
export function serviceLifeCategory(line: { materialText: string; elementType?: string | null }): ServiceLifeCategory {
  const cls = (line.elementType ?? '').toLowerCase();
  for (const c of SERVICE_LIFE_CATEGORIES) {
    if (c.ifcClasses?.includes(cls)) return c;
    if (c.material?.test(line.materialText)) return c;
  }
  return STRUCTURE_CATEGORY;
}

const sumStages = (line: WlLine, pick: (s: Stage) => boolean): number | null => {
  const hits = line.stages.filter((s) => pick(s.stage));
  return hits.length ? hits.reduce((a, s) => a + s.kgCo2e, 0) : null;
};
const isInitial = (s: Stage) => s === 'A1-A3' || s === 'A4' || s === 'A5';
const isEol = (s: Stage) => s === 'C1' || s === 'C2' || s === 'C3' || s === 'C4';

/**
 * Components from the existing embodied-carbon result (included lines only). `serviceLifeOverrides`
 * maps a category key to years (null = never replaced) and replaces the configured default.
 */
export function componentsFromResult(
  result: Pick<WlResult, 'lines'>,
  serviceLifeOverrides: Record<string, number | null> = {},
): Component[] {
  const map = new Map<string, Component>();
  for (const line of result.lines) {
    if (!line.included) continue;
    const cat = serviceLifeCategory(line);
    const overridden = Object.prototype.hasOwnProperty.call(serviceLifeOverrides, cat.key);
    const key = `${cat.key}|${line.materialText}`;
    const cur = map.get(key) ?? {
      key,
      label: line.materialText,
      categoryKey: cat.key,
      categoryLabel: cat.label,
      serviceLifeYears: overridden ? serviceLifeOverrides[cat.key] : cat.years,
      serviceLifeSource: overridden ? 'Set by the user' : cat.source,
      initialKg: 0,
      endOfLifeKg: null,
      lines: 0,
    };
    cur.initialKg += sumStages(line, isInitial) ?? 0;
    const eol = sumStages(line, isEol);
    if (eol !== null) cur.endOfLifeKg = (cur.endOfLifeKg ?? 0) + eol;
    cur.lines += 1;
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => b.initialKg - a.initialKg || a.key.localeCompare(b.key));
}

export function wholeLifeInputFromResult(
  v: { id: number; name: string; result: WlResult; energy: EnergyInput[] },
  serviceLifeOverrides: Record<string, number | null> = {},
): WholeLifeInput {
  const included = v.result.lines.filter((l) => l.included);
  const declared = new Set(included.flatMap((l) => l.stages.map((s) => s.stage)));
  return {
    id: v.id,
    name: v.name,
    components: componentsFromResult(v.result, serviceLifeOverrides),
    moduleDKg: v.result.totals.D,
    declaredStages: [...declared],
    excludedLines: v.result.excluded.length,
    linesTotal: included.length + v.result.excluded.length,
    energy: v.energy,
  };
}

// ---------------------------------------------------------------------------
// Operational energy (B6)
// ---------------------------------------------------------------------------

export type OperationalResult = {
  /** kg CO₂e per year; null when no energy was entered */
  annualKg: number | null;
  rows: { endUse: EndUse; carrier: EnergyCarrier; kwhPerYear: number; factor: number | null; factorSource: 'user' | 'default' | 'missing'; kg: number | null }[];
  /** Rows that could not be counted (no factor) */
  missingFactors: { endUse: EndUse; carrier: EnergyCarrier }[];
};

/** Annual operational GWP = Σ delivered kWh × emission factor. A row without a factor is reported, not counted. */
export function operationalAnnual(energy: EnergyInput[]): OperationalResult {
  const rows = energy.map((e) => {
    const user = e.factorKgPerKwh ?? null;
    const def = carrierDef(e.carrier)?.kgCo2ePerKwh ?? null;
    const factor = user ?? def;
    return {
      endUse: e.endUse,
      carrier: e.carrier,
      kwhPerYear: e.kwhPerYear,
      factor,
      factorSource: (user !== null ? 'user' : def !== null ? 'default' : 'missing') as 'user' | 'default' | 'missing',
      kg: factor === null ? null : e.kwhPerYear * factor,
    };
  });
  const counted = rows.filter((r) => r.kg !== null);
  return {
    annualKg: energy.length === 0 ? null : counted.reduce((a, r) => a + (r.kg ?? 0), 0),
    rows,
    missingFactors: rows.filter((r) => r.kg === null).map((r) => ({ endUse: r.endUse, carrier: r.carrier })),
  };
}

// ---------------------------------------------------------------------------
// Cumulative curve
// ---------------------------------------------------------------------------

export type YearPoint = {
  year: number;
  /** cumulative values, kg CO₂e */
  embodied: number;
  operational: number;
  replacement: number;
  endOfLife: number;
  total: number;
};

export type LifeEvent = {
  year: number;
  kind: 'replacement' | 'end_of_life';
  kg: number;
  items: { label: string; category: string; kg: number }[];
};

export type ModuleStatus = { module: string; label: string; status: 'included' | 'partial' | 'excluded'; note: string };

export type WholeLifeResult = {
  id: number;
  name: string;
  periodYears: number;
  initialKg: number;
  annualOperationalKg: number | null;
  operational: OperationalResult;
  replacementKg: number;
  endOfLifeKg: number;
  totalKg: number;
  moduleDKg: number;
  points: YearPoint[];
  events: LifeEvent[];
  modules: ModuleStatus[];
  /** Plain-language list of what is missing or uncertain */
  missing: string[];
};

/** Years (1..period-1) in which a component with this service life is replaced. */
export function replacementYears(serviceLifeYears: number | null, periodYears: number): number[] {
  if (serviceLifeYears === null || !(serviceLifeYears > 0)) return [];
  const out: number[] = [];
  // Replaced at every multiple of its service life that falls before the end of the study period
  // (EN 15978: ceil(RSP / ESL) − 1 replacements). A component reaching end of life exactly at the
  // end of the period is not replaced; it is demolished with the building.
  for (let y = serviceLifeYears; y < periodYears - 1e-9; y += serviceLifeYears) out.push(Math.round(y));
  return out;
}

export function computeWholeLife(input: WholeLifeInput, periodYears: number): WholeLifeResult {
  const N = Math.max(1, Math.floor(periodYears));
  const op = operationalAnnual(input.energy);
  const annual = op.annualKg ?? 0;
  const initialKg = input.components.reduce((a, c) => a + c.initialKg, 0);

  // Replacement events: new component (A1–A5) plus disposal of the old one (C1–C4, if declared).
  const byYear = new Map<number, LifeEvent>();
  for (const c of input.components) {
    const perEvent = c.initialKg + (c.endOfLifeKg ?? 0);
    for (const y of replacementYears(c.serviceLifeYears, N)) {
      const ev = byYear.get(y) ?? { year: y, kind: 'replacement' as const, kg: 0, items: [] };
      ev.kg += perEvent;
      ev.items.push({ label: c.label, category: c.categoryLabel, kg: perEvent });
      byYear.set(y, ev);
    }
  }
  const events = [...byYear.values()].sort((a, b) => a.year - b.year);
  for (const e of events) e.items.sort((a, b) => b.kg - a.kg);

  const eolItems = input.components
    .filter((c) => c.endOfLifeKg !== null)
    .map((c) => ({ label: c.label, category: c.categoryLabel, kg: c.endOfLifeKg! }))
    .sort((a, b) => b.kg - a.kg);
  const endOfLifeKg = eolItems.reduce((a, i) => a + i.kg, 0);
  if (eolItems.length) events.push({ year: N, kind: 'end_of_life', kg: endOfLifeKg, items: eolItems });

  const points: YearPoint[] = [];
  let replacement = 0;
  for (let y = 0; y <= N; y++) {
    replacement += byYear.get(y)?.kg ?? 0;
    const operational = annual * y;
    const eol = y === N ? endOfLifeKg : 0;
    points.push({ year: y, embodied: initialKg, operational, replacement, endOfLife: eol, total: initialKg + operational + replacement + eol });
  }
  const last = points[points.length - 1];

  const declared = new Set(input.declaredStages);
  const has = (s: Stage) => declared.has(s);
  const eolDeclared = (['C1', 'C2', 'C3', 'C4'] as Stage[]).filter(has);
  const modules: ModuleStatus[] = [
    { module: 'A1–A3', label: 'Product', status: 'included', note: 'From the matched EPDs (existing LCA result).' },
    {
      module: 'A4–A5',
      label: 'Transport and construction',
      status: has('A4') || has('A5') ? 'partial' : 'excluded',
      note: has('A4') || has('A5') ? 'Included where the EPD declares it; not declared on every line.' : 'Not declared by the EPDs.',
    },
    { module: 'B1', label: 'Use', status: 'excluded', note: 'Not modelled.' },
    { module: 'B2', label: 'Maintenance', status: 'excluded', note: 'No maintenance data; not modelled (not zero).' },
    { module: 'B3', label: 'Repair', status: 'excluded', note: 'Not modelled.' },
    {
      module: 'B4',
      label: 'Replacement',
      status: 'included',
      note: 'Component A1–A5 plus C1–C4 at each end of service life (RICS 2017 Table 9 defaults).',
    },
    { module: 'B5', label: 'Refurbishment', status: 'excluded', note: 'Renovation scenarios are not modelled yet.' },
    {
      module: 'B6',
      label: 'Operational energy',
      status: op.annualKg === null ? 'excluded' : op.missingFactors.length ? 'partial' : 'included',
      note:
        op.annualKg === null
          ? 'No annual energy entered for this variant.'
          : op.missingFactors.length
            ? 'Some energy rows have no emission factor and are not counted.'
            : 'Delivered energy × constant emission factor.',
    },
    { module: 'B7', label: 'Operational water', status: 'excluded', note: 'Not modelled.' },
    {
      module: 'C1–C4',
      label: 'End of life',
      status: eolDeclared.length === 0 ? 'excluded' : 'partial',
      note: eolDeclared.length === 0 ? 'Not declared by the EPDs.' : `Declared stages ${eolDeclared.join(', ')}, where the EPD declares them; added in the last year.`,
    },
    { module: 'D', label: 'Beyond the system boundary', status: 'excluded', note: 'Reported separately, never added.' },
  ];

  const missing: string[] = [];
  if (op.annualKg === null) missing.push(`${input.name}: no annual energy consumption entered, so operational carbon (B6) is not included.`);
  for (const m of op.missingFactors) missing.push(`${input.name}: no emission factor for ${m.carrier} (${m.endUse}); that energy is not counted.`);
  if (input.excludedLines > 0)
    missing.push(`${input.name}: ${input.excludedLines} of ${input.linesTotal} bill-of-quantities lines have no usable EPD and are not in the embodied carbon.`);
  if (eolDeclared.length === 0) missing.push(`${input.name}: no end-of-life (C1–C4) data in the EPDs.`);

  return {
    id: input.id,
    name: input.name,
    periodYears: N,
    initialKg,
    annualOperationalKg: op.annualKg,
    operational: op,
    replacementKg: last.replacement,
    endOfLifeKg,
    totalKg: last.total,
    moduleDKg: input.moduleDKg,
    points,
    events,
    modules,
    missing,
  };
}

// ---------------------------------------------------------------------------
// Comparison
// ---------------------------------------------------------------------------

export type Crossing = {
  /** First year in which the new leader is lower or equal */
  year: number;
  /** Variant id that is lower after the crossing */
  newLeaderId: number;
};

/**
 * Years where the lower cumulative curve changes. `a` and `b` are cumulative totals indexed by year.
 * A tie that ends with the same leader is not a crossing; a tie that ends with the other leader
 * counts from the first tied year.
 */
export function findCrossings(a: number[], b: number[], ids: [number, number]): Crossing[] {
  const n = Math.min(a.length, b.length);
  const out: Crossing[] = [];
  const sign = (y: number) => {
    const d = a[y] - b[y];
    return Math.abs(d) <= 1e-9 * Math.max(1, Math.abs(a[y]), Math.abs(b[y])) ? 0 : d > 0 ? 1 : -1;
  };
  let prev = n ? sign(0) : 0;
  let tieStart: number | null = null;
  for (let y = 1; y < n; y++) {
    const s = sign(y);
    if (s === 0) {
      tieStart ??= y;
      continue;
    }
    if (prev !== 0 && s !== prev) out.push({ year: tieStart ?? y, newLeaderId: s > 0 ? ids[1] : ids[0] });
    prev = s;
    tieStart = null;
  }
  // A curve that ties at the very end after leading the other way still counts as a break-even.
  if (tieStart !== null && prev !== 0) out.push({ year: tieStart, newLeaderId: prev > 0 ? ids[0] : ids[1] });
  return out;
}

export type Factor = { key: 'embodied' | 'operational' | 'replacement' | 'end_of_life'; label: string; aKg: number; bKg: number; diffKg: number };

export type Comparison = {
  periodYears: number;
  a: { id: number; name: string };
  b: { id: number; name: string };
  initialDiffKg: number;
  /** (b − a) / a × 100; null when a is 0 */
  initialDiffPct: number | null;
  annualOperationalDiffKg: number | null;
  totalA: number;
  totalB: number;
  /** Lower variant at the end of the period; null on a tie */
  lowerId: number | null;
  savingsKg: number;
  /** savings as % of the higher total */
  savingsPct: number;
  crossings: Crossing[];
  breakEvenYear: number | null;
  /** True when there is exactly one crossing (the lead, once taken, is kept to the end) */
  advantagePersists: boolean | null;
  /** Contributions at the end of the period, largest absolute difference first */
  factors: Factor[];
  /** Reasons the comparison is not like-for-like */
  warnings: string[];
  summary: string;
};

const pctOf = (part: number, whole: number) => (whole === 0 ? null : (part / whole) * 100);
const fmtPct = (n: number) => `${Math.round(Math.abs(n))}%`;

export function compareWholeLife(a: WholeLifeResult, b: WholeLifeResult): Comparison {
  if (a.periodYears !== b.periodYears) throw new Error('Variants must be compared over the same study period');
  const N = a.periodYears;
  const lastA = a.points[a.points.length - 1];
  const lastB = b.points[b.points.length - 1];
  const crossings = findCrossings(a.points.map((p) => p.total), b.points.map((p) => p.total), [a.id, b.id]);
  const diff = lastA.total - lastB.total;
  const lowerId = Math.abs(diff) <= 1e-9 * Math.max(1, Math.abs(lastA.total)) ? null : diff > 0 ? b.id : a.id;
  const higher = Math.max(lastA.total, lastB.total);
  const savingsKg = Math.abs(diff);

  const factors: Factor[] = (
    [
      { key: 'embodied', label: 'Initial embodied carbon (A1–A5)', aKg: lastA.embodied, bKg: lastB.embodied },
      { key: 'operational', label: 'Operational energy (B6)', aKg: lastA.operational, bKg: lastB.operational },
      { key: 'replacement', label: 'Replacements (B4)', aKg: lastA.replacement, bKg: lastB.replacement },
      { key: 'end_of_life', label: 'End of life (C1–C4)', aKg: lastA.endOfLife, bKg: lastB.endOfLife },
    ] as const
  )
    .map((f) => ({ ...f, diffKg: f.bKg - f.aKg }))
    .sort((x, y) => Math.abs(y.diffKg) - Math.abs(x.diffKg));

  const warnings: string[] = [];
  const statusOf = (r: WholeLifeResult, m: string) => r.modules.find((x) => x.module === m)?.status;
  for (const m of ['B6', 'C1–C4', 'A4–A5']) {
    const sa = statusOf(a, m);
    const sb = statusOf(b, m);
    if (sa !== sb) warnings.push(`Module ${m} is ${sa} for ${a.name} but ${sb} for ${b.name}; the totals are not like-for-like.`);
  }
  if (a.annualOperationalKg === null && b.annualOperationalKg === null)
    warnings.push('No operational energy entered for either variant: the curves show embodied carbon and replacements only.');

  const breakEvenYear = crossings.length ? crossings[0].year : null;
  const comparison: Omit<Comparison, 'summary'> = {
    periodYears: N,
    a: { id: a.id, name: a.name },
    b: { id: b.id, name: b.name },
    initialDiffKg: b.initialKg - a.initialKg,
    initialDiffPct: pctOf(b.initialKg - a.initialKg, a.initialKg),
    annualOperationalDiffKg: a.annualOperationalKg === null || b.annualOperationalKg === null ? null : b.annualOperationalKg - a.annualOperationalKg,
    totalA: lastA.total,
    totalB: lastB.total,
    lowerId,
    savingsKg,
    savingsPct: higher > 0 ? (savingsKg / higher) * 100 : 0,
    crossings,
    breakEvenYear,
    advantagePersists: crossings.length ? crossings.length === 1 : null,
    factors,
    warnings,
  };
  return { ...comparison, summary: summarize(comparison, a, b) };
}

/** One-paragraph, code-generated summary (all numbers come from the comparison). */
function summarize(c: Omit<Comparison, 'summary'>, a: WholeLifeResult, b: WholeLifeResult): string {
  if (c.lowerId === null) return `${a.name} and ${b.name} produce the same cumulative carbon after ${c.periodYears} years.`;
  const low = c.lowerId === a.id ? a : b;
  const high = c.lowerId === a.id ? b : a;
  const initialPct = pctOf(low.initialKg - high.initialKg, high.initialKg);
  let s = `${low.name} produces ${fmtPct(c.savingsPct)} less cumulative carbon than ${high.name} after ${c.periodYears} years`;
  if (initialPct !== null && initialPct > 0.5) s += `, despite having ${fmtPct(initialPct)} higher initial embodied emissions`;
  s += '.';
  const own = c.crossings.filter((x) => x.newLeaderId === low.id);
  if (c.crossings.length === 0) s += ` It stays lower or equal throughout the period.`;
  else if (c.crossings.length === 1 && own.length) s += ` Its carbon break-even occurs in year ${own[0].year}.`;
  else
    s += ` The curves cross ${c.crossings.length} times (years ${c.crossings.map((x) => x.year).join(', ')}), mostly because of replacement events; ${low.name} is lower from year ${c.crossings[c.crossings.length - 1].year}.`;
  return s;
}
