/**
 * EU Level(s) framework (#57): the 6 macro-objectives and 16 indicators, with the values this app
 * can calculate from the model and LCA, values imported by the user, and what is missing.
 * Reporting aid only: Level(s) has no certification and this is not one.
 * Source: https://green-forum.ec.europa.eu/green-business/levels/quick-introduction-levels_en
 */
import { assessCircularity } from './circularity';
import { num, str, yes } from './inputs';
import type { IndicatorStatus, ProjectContext, Scenario } from './types';

export const LEVELS_SOURCE = 'European Commission, Level(s) common EU framework for sustainable buildings (indicators 1.1–6.2)';
export const DEFAULT_STUDY_PERIOD = 50;

export const MACRO_OBJECTIVES = [
  { n: 1, title: 'Greenhouse gas and air pollutant emissions along a building’s life cycle' },
  { n: 2, title: 'Resource efficient and circular material life cycles' },
  { n: 3, title: 'Efficient use of water resources' },
  { n: 4, title: 'Healthy and comfortable spaces' },
  { n: 5, title: 'Adaptation and resilience to climate change' },
  { n: 6, title: 'Optimised life cycle cost and value' },
] as const;

export type LevelsIndicator = {
  code: string;
  macro: number;
  title: string;
  unit: string;
  status: IndicatorStatus;
  value: number | null;
  /** Value as shown, with unit or qualitative state */
  display: string;
  source: string;
  methodology: string;
  /** Data still needed for a full assessment */
  missing: string[];
  /** Tab of the sustainability page where the data is entered */
  tab: string;
};

export const studyPeriod = (p: ProjectContext) => num(p.inputs.values, 'p.study_period') ?? DEFAULT_STUDY_PERIOD;

const f = (n: number, d = 1) => n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
const reported = (value: number | null, unit: string, d = 1) => (value === null ? '–' : `${f(value, d)} ${unit}`);

export function assessLevels(project: ProjectContext, s: Scenario): LevelsIndicator[] {
  const v = s.inputs.values;
  const src = (k: string, fallback: string) => s.inputs.sources[k] || fallback;
  const gfa = project.gfaM2;
  const period = studyPeriod(project);
  const circ = assessCircularity(s, period);
  const out: LevelsIndicator[] = [];
  const add = (i: LevelsIndicator) => out.push(i);
  const simple = (code: string, macro: number, title: string, unit: string, key: string, method: string, tab: string, d = 1) => {
    const value = num(v, key);
    add({
      code, macro, title, unit, value, tab,
      status: value === null ? 'unavailable' : 'reported',
      display: reported(value, unit, d),
      source: value === null ? '–' : src(key, 'Entered by the user'),
      methodology: method,
      missing: value === null ? [method] : [],
    });
  };

  // 1 GHG
  const ped = num(v, 'energy.primary');
  add({
    code: '1.1', macro: 1, title: 'Use stage energy performance', unit: 'kWh/m²·yr', value: ped, tab: 'energy',
    status: ped === null ? 'unavailable' : 'reported',
    display: reported(ped, 'kWh/m²·yr'),
    source: ped === null ? '–' : `${src('energy.primary', 'Entered by the user')}${str(v, 'energy.tool') ? ` (${str(v, 'energy.tool')})` : ''}`,
    methodology: 'Primary energy demand from the national calculation method or a simulation (EN ISO 52000-1). Not derived from material data.',
    missing: ped === null ? ['Primary energy demand from an energy calculation'] : [],
  });
  const allStages = s.declared.product && s.declared.construction && s.declared.use && s.declared.eol;
  const gwp = gfa ? s.totals.aToC / gfa / period : null;
  const notDeclared = [!s.declared.product && 'A1–A3', !s.declared.construction && 'A4–A5', !s.declared.use && 'B1–B7', !s.declared.eol && 'C1–C4'].filter(Boolean) as string[];
  add({
    code: '1.2', macro: 1, title: 'Life cycle Global Warming Potential', unit: 'kg CO₂e/m²·yr', value: gwp, tab: 'overview',
    status: gwp === null ? 'unavailable' : allStages && s.coveragePct >= 99.5 ? 'calculated' : 'partial',
    display: gwp === null ? '–' : `${f(gwp, 2)} kg CO₂e/m²·yr`,
    source: `LCA of this app: matched EPDs per material line (${s.linesIncluded} of ${s.linesTotal} lines counted)`,
    methodology: `EN 15978 modules declared by the EPDs, A–C total ÷ floor area ÷ ${period}-year reference study period. Module D reported separately.`,
    missing: [
      ...(gfa ? [] : ['Floor area (project settings)']),
      ...(notDeclared.length ? [`Modules not declared: ${notDeclared.join(', ')}`] : []),
      ...(s.coveragePct < 99.5 ? [`${s.linesTotal - s.linesIncluded} material lines not counted`] : []),
      ...(s.energy.length ? [] : ['Operational energy B6 (whole-life page)']),
    ],
  });

  // 2 Resources
  add({
    code: '2.1', macro: 2, title: 'Bill of quantities, materials and lifespans', unit: 't', value: circ.massKg === null ? null : circ.massKg / 1000, tab: 'circularity',
    status: s.materials.length === 0 ? 'unavailable' : circ.massCoveragePct >= 99.5 ? 'calculated' : 'partial',
    display: s.materials.length === 0 ? '–' : `${s.materials.length} materials${circ.massKg ? `, ${f(circ.massKg / 1000)} t` : ''}`,
    source: 'Bill of quantities and IFC of this variant; service lives from RICS 2017 Table 9',
    methodology: 'Mass from quantity × density (or thickness × density); lifespans per component category.',
    missing: circ.massCoveragePct < 99.5 ? [`Mass unknown for ${Math.round(100 - circ.massCoveragePct)}% of materials (density missing)`] : [],
  });
  const cdw = num(v, 'levels.cdw');
  const rec = circ.cdwRecoveryPct;
  add({
    code: '2.2', macro: 2, title: 'Construction & demolition waste and materials', unit: 'kg/m²', value: cdw, tab: 'circularity',
    status: cdw === null && rec === null ? 'unavailable' : cdw !== null && rec !== null ? 'reported' : 'partial',
    display: [cdw === null ? null : `${f(cdw, 0)} kg/m²`, rec === null ? null : `${f(rec, 0)}% recovered`].filter(Boolean).join(', ') || '–',
    source: cdw === null && rec === null ? '–' : src('levels.cdw', 'Entered by the user'),
    methodology: 'Waste generated per m² and share prepared for reuse, recycling or recovery (site waste records or estimate).',
    missing: [...(cdw === null ? ['Waste generated (kg/m²)'] : []), ...(rec === null ? ['Recovery rate (%)'] : [])],
  });
  const adapt = yes(v, 'levels.adaptability');
  add({
    code: '2.3', macro: 2, title: 'Design for adaptability and renovation', unit: 'checklist', value: null, tab: 'circularity',
    status: adapt ? 'reported' : 'unavailable',
    display: adapt === null ? '–' : adapt ? 'Assessed' : 'Not assessed',
    source: adapt ? src('levels.adaptability', 'Entered by the user') : '–',
    methodology: 'Level(s) 2.3 qualitative checklist (structure, layout flexibility, services).',
    missing: adapt ? [] : ['Adaptability checklist'],
  });
  add({
    code: '2.4', macro: 2, title: 'Design for deconstruction, reuse and recycling', unit: '% mass with reversible connections', value: circ.reversible.pct, tab: 'circularity',
    status: circ.reversible.pct === null ? 'unavailable' : circ.reversible.coveragePct >= 99.5 ? 'calculated' : 'partial',
    display: circ.reversible.pct === null ? '–' : `${f(circ.reversible.pct, 0)}% reversible (data for ${f(circ.reversible.coveragePct, 0)}% of mass)`,
    source: 'Connection type per material, entered on the Circularity tab',
    methodology: 'Mass-weighted share of materials with dry or mechanical connections (ISO 20887 reversible connections principle).',
    missing: circ.reversible.coveragePct < 99.5 ? ['Connection type for the remaining materials'] : [],
  });

  // 3 Water
  simple('3.1', 3, 'Use stage water consumption', 'm³/occupant·yr', 'levels.water', 'Water calculation from fittings and occupancy (Level(s) 3.1 tool).', 'levels');

  // 4 Health and comfort
  const co2 = num(v, 'comfort.co2');
  const vent = num(v, 'comfort.ventilation');
  add({
    code: '4.1', macro: 4, title: 'Indoor air quality', unit: 'ppm CO₂ above outdoor', value: co2, tab: 'comfort',
    status: co2 === null && vent === null ? 'unavailable' : co2 !== null && vent !== null ? 'reported' : 'partial',
    display: [co2 === null ? null : `${f(co2, 0)} ppm`, vent === null ? null : `${f(vent)} l/s·person`].filter(Boolean).join(', ') || '–',
    source: co2 === null && vent === null ? '–' : src('comfort.co2', 'Entered by the user'),
    methodology: 'Ventilation design and CO₂ per EN 16798-1; material emissions (VOC, formaldehyde) from test reports.',
    missing: [...(co2 === null ? ['CO₂ concentration'] : []), ...(vent === null ? ['Ventilation rate'] : [])],
  });
  simple('4.2', 4, 'Time outside of thermal comfort range', '% of hours', 'comfort.overheat', 'Dynamic simulation or measurement against EN 16798-1 category limits.', 'comfort');
  simple('4.3', 4, 'Lighting and visual comfort', '% daylight factor', 'comfort.daylight', 'Daylight simulation (EN 17037).', 'comfort');
  const air = num(v, 'comfort.airborne'), imp = num(v, 'comfort.impact'), fac = num(v, 'comfort.facade');
  const ac = [air, imp, fac].filter((x) => x !== null).length;
  add({
    code: '4.4', macro: 4, title: 'Acoustics and protection against noise', unit: 'dB', value: air, tab: 'comfort',
    status: ac === 0 ? 'unavailable' : ac === 3 ? 'reported' : 'partial',
    display: [air === null ? null : `airborne ${f(air, 0)} dB`, imp === null ? null : `impact ${f(imp, 0)} dB`, fac === null ? null : `facade ${f(fac, 0)} dB`].filter(Boolean).join(', ') || '–',
    source: ac ? src('comfort.airborne', 'Entered by the user') : '–',
    methodology: 'Acoustic design calculation (EN ISO 12354) or site measurement (EN ISO 16283).',
    missing: [...(air === null ? ['Airborne sound insulation'] : []), ...(imp === null ? ['Impact sound'] : []), ...(fac === null ? ['Facade insulation'] : [])],
  });

  // 5 Adaptation
  simple('5.1', 5, 'Protection of occupier health and thermal comfort', '% of hours (2050 climate)', 'road.overheat_2050', 'Simulation with future climate weather files (e.g. 2030 and 2050).', 'roadmap');
  const rated = Object.values(project.inputs.hazards).filter((x) => x != null).length;
  const riskDone = yes(project.inputs.values, 'p.climate_risk_done');
  add({
    code: '5.2', macro: 5, title: 'Increased risk of extreme weather events', unit: 'hazards rated', value: rated || null, tab: 'roadmap',
    status: rated === 0 ? 'unavailable' : riskDone ? 'reported' : 'partial',
    display: rated ? `${rated} hazards rated${riskDone ? ', risk assessment done' : ''}` : '–',
    source: rated ? 'Project climate hazard ratings' : '–',
    methodology: 'Location-specific hazard screening (Taxonomy Appendix A hazards) and design measures.',
    missing: rated ? (riskDone ? [] : ['Climate risk and vulnerability assessment']) : ['Hazard ratings for the location'],
  });
  const drain = yes(v, 'levels.drainage');
  add({
    code: '5.3', macro: 5, title: 'Sustainable drainage', unit: 'measures', value: null, tab: 'levels',
    status: drain === null ? 'unavailable' : 'reported',
    display: drain === null ? '–' : drain ? 'Measures in design' : 'No measures',
    source: drain === null ? '–' : src('levels.drainage', 'Entered by the user'),
    methodology: 'Runoff and drainage design (green roof, retention, permeable surfaces).',
    missing: drain === null ? ['Drainage design'] : [],
  });

  // 6 Cost and value
  const capex = num(v, 'cost.capex'), opex = num(v, 'cost.opex');
  const lcc = capex !== null && opex !== null ? capex / period + opex : null;
  add({
    code: '6.1', macro: 6, title: 'Life cycle costs', unit: '€/m²·yr', value: lcc, tab: 'levels',
    status: lcc === null ? (capex !== null || opex !== null ? 'partial' : 'unavailable') : 'partial',
    display: lcc === null ? '–' : `${f(lcc, 0)} €/m²·yr (simplified)`,
    source: lcc === null ? '–' : 'Construction and operating cost entered by the user',
    methodology: `Simplified and undiscounted: construction cost ÷ ${period} years + annual operating cost. A full LCC (EN 16627, ISO 15686-5) discounts and adds replacement and end-of-life costs.`,
    missing: [...(capex === null ? ['Construction cost'] : []), ...(opex === null ? ['Operating cost'] : []), 'Discounting and replacement costs'],
  });
  const vr = yes(v, 'levels.value_risk');
  add({
    code: '6.2', macro: 6, title: 'Value creation and risk factors', unit: 'rating', value: null, tab: 'levels',
    status: vr ? 'reported' : 'unavailable',
    display: vr ? 'Rated' : '–',
    source: vr ? src('levels.value_risk', 'Entered by the user') : '–',
    methodology: 'Reliability rating of the reported indicators for valuation (Level(s) 6.2).',
    missing: vr ? [] : ['Value and risk rating'],
  });
  return out;
}
