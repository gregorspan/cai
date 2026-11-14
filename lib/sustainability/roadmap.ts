/**
 * Climate resilience and 2050 decarbonisation roadmap (#63). Embodied and operational carbon are
 * kept apart. Operational emissions are projected year by year from the energy entered on the
 * whole-life page under two stated assumptions (constant grid factor, and a linear decline to a
 * user-entered 2050 factor); the gap between them is shown as the uncertainty band. Pathways
 * (e.g. CRREM) are supplied by the user with their source; none is bundled.
 */
import { operationalAnnual, type EnergyInput } from '@/lib/calc/wholelife';
import { num, type Pathway, type ProjectInputs } from './inputs';
import type { Scenario } from './types';

export const ROADMAP_END = 2050;
export const FOSSIL_CARRIERS = ['natural_gas', 'heating_oil', 'lpg'] as const;

export type Framework = { name: string; kind: 'binding' | 'voluntary'; what: string };
/** Binding regulation vs voluntary benchmarks, shown so the two are never mixed up. */
export const FRAMEWORKS: Framework[] = [
  { name: 'EPBD 2010/31/EU + national NZEB rules', kind: 'binding', what: 'Nearly zero-energy buildings (NZEB): very high energy performance, low remaining demand covered largely by renewables. Applies to new buildings until the recast is transposed.' },
  {
    name: 'EPBD recast (EU) 2024/1275',
    kind: 'binding',
    what: 'Zero-emission buildings (ZEB): very high energy performance, no on-site carbon emissions from fossil fuels, zero or very low operational emissions. New public buildings from 1 January 2028, all new buildings from 1 January 2030. Life-cycle GWP to be calculated and disclosed for new buildings, first large ones (2028), then all (2030). Transposition deadline 29 May 2026.',
  },
  { name: 'EU Taxonomy 7.1', kind: 'voluntary', what: 'Disclosure framework for sustainable finance; binding only for reporting entities.' },
  { name: 'Level(s)', kind: 'voluntary', what: 'Common EU reporting framework; no thresholds, no certification.' },
  { name: 'CRREM pathways', kind: 'voluntary', what: 'Science-based decarbonisation pathways for real estate (1.5 °C). Pathway data are published by CRREM under their own terms of use; check the licence before using them commercially. Enter the values for your asset type and country yourself.' },
];

export type RoadmapYear = { year: number; opConstKg: number | null; opDecarbKg: number | null; intensityConst: number | null; intensityDecarb: number | null; pathway: number | null };
export type RoadmapResult = {
  startYear: number;
  years: RoadmapYear[];
  embodiedUpfrontKg: number;
  embodiedEolKg: number;
  renovationKg: number;
  cumulativeConstKg: number | null;
  cumulativeDecarbKg: number | null;
  strandingConst: number | null;
  strandingDecarb: number | null;
  fossilOnSite: string[];
  energyEntered: boolean;
  rowsWithoutFactor: number;
  assumptions: string[];
  overheatNow: number | null;
  overheat2050: number | null;
};

/** Linear interpolation of a pathway; null outside its range. */
export function pathwayAt(p: Pathway | null, year: number): number | null {
  if (!p) return null;
  const pts = [...p.points].sort((a, b) => a.year - b.year);
  if (year < pts[0].year || year > pts[pts.length - 1].year) return null;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (year >= a.year && year <= b.year) return b.year === a.year ? a.value : a.value + ((b.value - a.value) * (year - a.year)) / (b.year - a.year);
  }
  return pts[pts.length - 1].value;
}

function annualKg(energy: EnergyInput[], year: number, startYear: number, grid2050: number | null, decarb: boolean, renovYear: number | null, renovPct: number): number | null {
  const op = operationalAnnual(energy);
  if (!energy.length) return null;
  let kg = 0;
  for (const r of op.rows) {
    if (r.factor === null) continue;
    let f = r.factor;
    if (decarb && r.carrier === 'electricity' && grid2050 !== null && year > startYear) {
      const t = Math.min(1, (year - startYear) / Math.max(1, ROADMAP_END - startYear));
      f = r.factor + (grid2050 - r.factor) * t;
    }
    kg += r.kwhPerYear * f;
  }
  if (renovYear !== null && year >= renovYear) kg *= 1 - renovPct / 100;
  return kg;
}

export function assessRoadmap(s: Scenario, project: { gfaM2: number | null; inputs: ProjectInputs }, startYear: number): RoadmapResult {
  const v = s.inputs.values;
  const grid2050 = num(project.inputs.values, 'p.grid_2050');
  const renovYear = num(v, 'road.renov_year');
  const renovPct = num(v, 'road.renov_energy') ?? 0;
  const renovKg = (num(v, 'road.renov_embodied') ?? 0) * 1000;
  const gfa = project.gfaM2;
  const years: RoadmapYear[] = [];
  for (let y = startYear; y <= ROADMAP_END; y++) {
    const c = annualKg(s.energy, y, startYear, grid2050, false, renovYear, renovPct);
    const d = grid2050 === null ? null : annualKg(s.energy, y, startYear, grid2050, true, renovYear, renovPct);
    years.push({
      year: y,
      opConstKg: c,
      opDecarbKg: d,
      intensityConst: c === null || !gfa ? null : c / gfa,
      intensityDecarb: d === null || !gfa ? null : d / gfa,
      pathway: pathwayAt(project.inputs.pathway, y),
    });
  }
  const sum = (pick: (y: RoadmapYear) => number | null) => (years.some((y) => pick(y) === null) ? null : years.reduce((a, y) => a + pick(y)!, 0));
  const strand = (pick: (y: RoadmapYear) => number | null) => years.find((y) => y.pathway !== null && pick(y) !== null && pick(y)! > y.pathway)?.year ?? null;
  const op = operationalAnnual(s.energy);
  const assumptions = [
    `Projection from ${startYear} to ${ROADMAP_END}, delivered energy constant every year as entered on the whole-life page.`,
    'Constant: today’s emission factor of every carrier stays the same until 2050.',
    grid2050 === null ? 'Decarbonising grid: not shown (enter the 2050 grid factor in the project data).' : `Decarbonising grid: electricity factor falls linearly to ${grid2050} kg CO₂e/kWh in ${ROADMAP_END}; other carriers constant.`,
    renovYear !== null ? `Renovation in ${renovYear}: −${renovPct}% energy, +${(renovKg / 1000).toFixed(1)} t CO₂e embodied.` : 'No future renovation entered.',
    'Climate change effects on heating and cooling demand are not modelled unless entered from a future-climate simulation.',
  ];
  return {
    startYear,
    years,
    embodiedUpfrontKg: s.totals.a1a3 + s.totals.construction,
    embodiedEolKg: s.totals.eol,
    renovationKg: renovKg,
    cumulativeConstKg: sum((y) => y.opConstKg),
    cumulativeDecarbKg: grid2050 === null ? null : sum((y) => y.opDecarbKg),
    strandingConst: strand((y) => y.intensityConst),
    strandingDecarb: strand((y) => y.intensityDecarb),
    fossilOnSite: [...new Set(s.energy.filter((e) => (FOSSIL_CARRIERS as readonly string[]).includes(e.carrier)).map((e) => e.carrier))],
    energyEntered: s.energy.length > 0,
    rowsWithoutFactor: op.rows.filter((r) => r.factor === null).length,
    assumptions,
    overheatNow: num(v, 'comfort.overheat'),
    overheat2050: num(v, 'road.overheat_2050'),
  };
}
