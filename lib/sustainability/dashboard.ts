/**
 * Integrated scenario dashboard (#62): existing LCA results plus Level(s), NEB, energy and comfort
 * metrics in one comparison. Every metric has a unit, a source and a data-quality status; missing
 * values are marked, never filled. There is deliberately no overall score: the user picks the
 * objectives that matter and sees, per metric, which scenario is better and why.
 */
import { num } from './inputs';
import { MACRO_OBJECTIVES } from './levels';
import type { Assessment } from './assess';
import type { ProjectContext } from './types';
import { materialClass, type MaterialClass } from './thermal';

export type Quality = 'calculated' | 'reported' | 'subjective' | 'missing';
export const QUALITY_LABELS: Record<Quality, string> = { calculated: 'Calculated', reported: 'Entered / imported', subjective: 'Occupant feedback', missing: 'Missing' };

export const OBJECTIVES = [
  ...MACRO_OBJECTIVES.map((m) => ({ key: `L${m.n}`, label: ['Climate', 'Resources', 'Water', 'Health & comfort', 'Resilience', 'Cost & value'][m.n - 1], title: `Level(s) ${m.n}: ${m.title}` })),
  { key: 'beautiful', label: 'Beautiful (NEB)', title: 'New European Bauhaus: Beautiful' },
  { key: 'together', label: 'Together (NEB)', title: 'New European Bauhaus: Together' },
] as const;
export type ObjectiveKey = (typeof OBJECTIVES)[number]['key'];

export type MetricValue = { value: number | null; quality: Quality; source: string };
export type MetricDef = {
  key: string;
  label: string;
  unit: string;
  better: 'lower' | 'higher';
  digits: number;
  objectives: ObjectiveKey[];
  /** NEB value the metric informs (Sustainable is the environmental group) */
  neb: 'sustainable' | 'beautiful' | 'together' | null;
  get: (a: Assessment, p: ProjectContext) => MetricValue;
};

const v = (value: number | null, quality: Exclude<Quality, 'missing'>, source: string): MetricValue =>
  value === null ? { value: null, quality: 'missing', source: '–' } : { value, quality, source };
const entered = (a: Assessment, key: string, fallback = 'Entered by the user') => v(num(a.scenario.inputs.values, key), 'reported', a.scenario.inputs.sources[key] || fallback);
const level = (a: Assessment, code: string) => a.levels.find((l) => l.code === code)!;

export const METRICS: MetricDef[] = [
  { key: 'gwp_a1a3', label: 'Embodied carbon A1–A3', unit: 'kg CO₂e/m²', better: 'lower', digits: 0, objectives: ['L1'], neb: 'sustainable', get: (a) => v(a.scenario.totals.perM2A1A3, 'calculated', 'LCA of this app (matched EPDs)') },
  { key: 'gwp_lc', label: 'Life-cycle GWP (Level(s) 1.2)', unit: 'kg CO₂e/m²·yr', better: 'lower', digits: 2, objectives: ['L1'], neb: 'sustainable', get: (a) => { const l = level(a, '1.2'); return v(l.value, 'calculated', l.source); } },
  { key: 'operational', label: 'Operational carbon B6', unit: 't CO₂e/yr', better: 'lower', digits: 1, objectives: ['L1'], neb: 'sustainable', get: (a) => v(a.operationalKg === null ? null : a.operationalKg / 1000, 'calculated', 'Energy entered on the whole-life page × emission factors') },
  { key: 'ped', label: 'Primary energy demand', unit: 'kWh/m²·yr', better: 'lower', digits: 0, objectives: ['L1'], neb: 'sustainable', get: (a) => entered(a, 'energy.primary') },
  { key: 'heating', label: 'Energy need for heating', unit: 'kWh/m²·yr', better: 'lower', digits: 0, objectives: ['L1'], neb: 'sustainable', get: (a) => entered(a, 'energy.heating_need') },
  { key: 'u_wall', label: 'U-value external walls', unit: 'W/m²K', better: 'lower', digits: 2, objectives: ['L1'], neb: 'sustainable', get: (a) => v(a.envelope.roles.find((r) => r.role === 'external_wall')?.u ?? null, 'calculated', 'ISO 6946 from the model build-ups') },
  { key: 'ua', label: 'Envelope ΣU·A (no thermal bridges)', unit: 'W/K', better: 'lower', digits: 0, objectives: ['L1'], neb: 'sustainable', get: (a) => v(a.envelope.uaComplete ? a.envelope.ua : null, 'calculated', 'ISO 6946 U-values × element areas from the model') },
  { key: 'reversible', label: 'Mass with reversible connections', unit: '%', better: 'higher', digits: 0, objectives: ['L2'], neb: 'sustainable', get: (a) => v(a.circularity.reversible.pct, 'reported', `Connection types for ${Math.round(a.circularity.reversible.coveragePct)}% of the mass`) },
  { key: 'recycled', label: 'Recycled content', unit: '% of mass', better: 'higher', digits: 0, objectives: ['L2'], neb: 'sustainable', get: (a) => v(a.circularity.recycledContent.pct, 'reported', `Declared for ${Math.round(a.circularity.recycledContent.coveragePct)}% of the mass`) },
  { key: 'cdw', label: 'C&D waste recovered', unit: '%', better: 'higher', digits: 0, objectives: ['L2'], neb: 'sustainable', get: (a) => entered(a, 'tax.cdw_recovery') },
  { key: 'water', label: 'Water consumption', unit: 'm³/occupant·yr', better: 'lower', digits: 1, objectives: ['L3'], neb: 'sustainable', get: (a) => entered(a, 'levels.water') },
  { key: 'overheat', label: 'Time outside comfort range', unit: '% of hours', better: 'lower', digits: 1, objectives: ['L4', 'beautiful'], neb: 'beautiful', get: (a) => entered(a, 'comfort.overheat') },
  { key: 'co2', label: 'CO₂ above outdoor (P95)', unit: 'ppm', better: 'lower', digits: 0, objectives: ['L4'], neb: 'beautiful', get: (a) => entered(a, 'comfort.co2') },
  { key: 'daylight', label: 'Daylight factor', unit: '%', better: 'higher', digits: 1, objectives: ['L4', 'beautiful'], neb: 'beautiful', get: (a) => entered(a, 'comfort.daylight') },
  { key: 'airborne', label: 'Airborne sound insulation', unit: 'dB', better: 'higher', digits: 0, objectives: ['L4', 'beautiful'], neb: 'beautiful', get: (a) => entered(a, 'comfort.airborne') },
  { key: 'impact', label: 'Impact sound level', unit: 'dB', better: 'lower', digits: 0, objectives: ['L4', 'beautiful'], neb: 'beautiful', get: (a) => entered(a, 'comfort.impact') },
  { key: 'feedback', label: 'Occupant satisfaction (survey)', unit: '1–5', better: 'higher', digits: 1, objectives: ['beautiful'], neb: 'beautiful', get: (a) => { const f = a.scenario.inputs.feedback; return f?.overall == null ? { value: null, quality: 'missing', source: '–' } : { value: f.overall, quality: 'subjective', source: `${f.respondents} respondents${f.date ? `, ${f.date}` : ''}` }; } },
  { key: 'overheat_2050', label: 'Time outside comfort range, 2050 climate', unit: '% of hours', better: 'lower', digits: 1, objectives: ['L5'], neb: 'beautiful', get: (a) => entered(a, 'road.overheat_2050') },
  { key: 'stranding', label: 'Exceeds decarbonisation pathway from', unit: 'year', better: 'higher', digits: 0, objectives: ['L5'], neb: null, get: (a, p) => (p.inputs.pathway && a.roadmap.energyEntered ? { value: a.roadmap.strandingConst ?? 2051, quality: 'calculated', source: `${p.inputs.pathway.name}; 2051 = stays below until 2050` } : { value: null, quality: 'missing', source: '–' }) },
  { key: 'capex', label: 'Construction cost', unit: '€/m²', better: 'lower', digits: 0, objectives: ['L6'], neb: null, get: (a) => entered(a, 'cost.capex') },
  { key: 'opex', label: 'Operating cost', unit: '€/m²·yr', better: 'lower', digits: 0, objectives: ['L6'], neb: null, get: (a) => entered(a, 'cost.opex') },
  { key: 'lcc', label: 'Life-cycle cost (simplified)', unit: '€/m²·yr', better: 'lower', digits: 0, objectives: ['L6'], neb: null, get: (a) => { const l = level(a, '6.1'); return v(l.value, 'calculated', l.methodology); } },
  { key: 'accessible', label: 'Accessible or adaptable units', unit: '%', better: 'higher', digits: 0, objectives: ['together'], neb: 'together', get: (a) => entered(a, 'neb.accessible_units') },
  { key: 'sessions', label: 'Participation sessions', unit: 'count', better: 'higher', digits: 0, objectives: ['together'], neb: 'together', get: (a) => entered(a, 'neb.sessions') },
];

export type MetricRow = {
  def: MetricDef;
  values: (MetricValue & { id: number; name: string })[];
  /** ids of the best scenario(s); empty when fewer than two values */
  best: number[];
  /** "X is 23% lower than Y …" for the best vs the worst value, with a driver where one is known */
  explanation: string | null;
};

const fmt = (n: number, d: number) => n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });

/** Largest material-class differences in A1–A3 between two scenarios (kg, b − a). */
export function carbonDrivers(a: Assessment, b: Assessment, top = 2): { cls: MaterialClass; diffKg: number }[] {
  const by = (x: Assessment) => {
    const m = new Map<MaterialClass, number>();
    for (const mat of x.scenario.materials) m.set(mat.cls, (m.get(mat.cls) ?? 0) + mat.a1a3Kg);
    return m;
  };
  const ma = by(a), mb = by(b);
  const keys = new Set([...ma.keys(), ...mb.keys()]);
  return [...keys]
    .map((cls) => ({ cls, diffKg: (mb.get(cls) ?? 0) - (ma.get(cls) ?? 0) }))
    .filter((d) => Math.abs(d.diffKg) >= 1)
    .sort((x, y) => Math.abs(y.diffKg) - Math.abs(x.diffKg))
    .slice(0, top);
}

const CLASS_NAMES: Record<MaterialClass, string> = {
  reinforced_concrete: 'reinforced concrete', concrete: 'concrete', steel: 'steel', aluminium: 'aluminium', timber: 'timber', gypsum_board: 'gypsum board',
  gypsum_fibre: 'gypsum fibre board', insulation: 'insulation', masonry: 'masonry', screed: 'screed', render: 'render', bitumen: 'bitumen', gravel: 'gravel',
  glass: 'glass', air: 'air layers', other: 'other materials',
};
export const className = (c: MaterialClass) => CLASS_NAMES[c];
export { materialClass };

export function metricRows(assessments: Assessment[], project: ProjectContext): MetricRow[] {
  return METRICS.map((def) => {
    const values = assessments.map((a) => ({ ...def.get(a, project), id: a.scenario.id, name: a.scenario.name }));
    const known = values.filter((x) => x.value !== null);
    if (known.length < 2) return { def, values, best: [], explanation: null };
    const sorted = [...known].sort((x, y) => (def.better === 'lower' ? x.value! - y.value! : y.value! - x.value!));
    const bestV = sorted[0].value!;
    const worst = sorted[sorted.length - 1];
    const best = known.filter((x) => Math.abs(x.value! - bestV) < 10 ** -(def.digits + 1)).map((x) => x.id);
    if (best.length === known.length) return { def, values, best: [], explanation: 'All scenarios with data are equal on this metric.' };
    const b0 = sorted[0];
    const diff = Math.abs(worst.value! - b0.value!);
    const pct = worst.value !== 0 ? (diff / Math.abs(worst.value!)) * 100 : null;
    let explanation = `${b0.name} is ${def.better === 'lower' ? 'lower' : 'higher'} than ${worst.name} by ${fmt(diff, def.digits)} ${def.unit}${pct !== null && def.unit !== '%' && def.unit !== 'year' ? ` (${fmt(pct, 0)}%)` : ''}.`;
    if (def.key === 'gwp_a1a3' || def.key === 'gwp_lc') {
      const A = assessments.find((a) => a.scenario.id === b0.id)!;
      const W = assessments.find((a) => a.scenario.id === worst.id)!;
      const drivers = carbonDrivers(A, W);
      if (drivers.length) explanation += ` Main difference: ${drivers.map((d) => `${className(d.cls)} (${d.diffKg > 0 ? '+' : '−'}${fmt(Math.abs(d.diffKg) / 1000, 1)} t in ${W.scenario.name})`).join(', ')}.`;
    }
    if (def.key === 'stranding') explanation = `${b0.name} stays below the pathway longer than ${worst.name}.`;
    return { def, values, best, explanation };
  });
}

export type TradeOff = { a: string; b: string; aBetter: string[]; bBetter: string[]; nebConflict: string | null };

/** Where two scenarios win on different metrics, and whether environment and occupant experience pull apart (NEB conflict). */
export function tradeOff(rows: MetricRow[], aId: number, bId: number): TradeOff | null {
  const aBetter: MetricRow[] = [], bBetter: MetricRow[] = [];
  let a = '', b = '';
  for (const r of rows) {
    const va = r.values.find((x) => x.id === aId), vb = r.values.find((x) => x.id === bId);
    if (!va || !vb) continue;
    a = va.name; b = vb.name;
    if (va.value === null || vb.value === null || Math.abs(va.value - vb.value) < 10 ** -(r.def.digits + 1)) continue;
    const aWins = r.def.better === 'lower' ? va.value < vb.value : va.value > vb.value;
    (aWins ? aBetter : bBetter).push(r);
  }
  if (!a) return null;
  const envA = aBetter.some((r) => r.def.neb === 'sustainable'), envB = bBetter.some((r) => r.def.neb === 'sustainable');
  const expA = aBetter.some((r) => r.def.neb === 'beautiful'), expB = bBetter.some((r) => r.def.neb === 'beautiful');
  const nebConflict =
    envA && expB && !envB
      ? `${a} performs better environmentally, but ${b} is better for occupants on ${bBetter.filter((r) => r.def.neb === 'beautiful').map((r) => r.def.label.toLowerCase()).join(', ')}.`
      : envB && expA && !envA
        ? `${b} performs better environmentally, but ${a} is better for occupants on ${aBetter.filter((r) => r.def.neb === 'beautiful').map((r) => r.def.label.toLowerCase()).join(', ')}.`
        : null;
  return { a, b, aBetter: aBetter.map((r) => r.def.label), bBetter: bBetter.map((r) => r.def.label), nebConflict };
}

/** Per scenario: on how many metrics of the chosen objectives it is best, out of the metrics with a comparison. */
export function focusWins(rows: MetricRow[], focus: string[]): { id: number; name: string; wins: number; of: number }[] {
  const inFocus = rows.filter((r) => r.best.length && (focus.length === 0 || r.def.objectives.some((o) => focus.includes(o))));
  const ids = rows[0]?.values.map((x) => ({ id: x.id, name: x.name })) ?? [];
  return ids.map((s) => ({ ...s, wins: inFocus.filter((r) => r.best.includes(s.id)).length, of: inFocus.length }));
}
