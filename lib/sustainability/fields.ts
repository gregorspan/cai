/**
 * Field catalogs for the sustainability inputs. One place for labels, units and help texts; the
 * forms render from these lists and the rules read the same keys. A field never has a default
 * value: what is not entered is missing.
 */

export type FieldKind = 'number' | 'yesno' | 'text' | 'choice';
export type FieldDef = {
  key: string;
  label: string;
  kind: FieldKind;
  unit?: string;
  help?: string;
  options?: readonly { value: string; label: string }[];
  min?: number;
  max?: number;
};

const n = (key: string, label: string, unit: string, help?: string, max = 1e6): FieldDef => ({ key, label, kind: 'number', unit, help, min: 0, max });
const yn = (key: string, label: string, help?: string): FieldDef => ({ key, label, kind: 'yesno', help });
const t = (key: string, label: string, help?: string): FieldDef => ({ key, label, kind: 'text', help });
const c = (key: string, label: string, options: readonly { value: string; label: string }[], help?: string): FieldDef => ({ key, label, kind: 'choice', options, help });

/** NEB Compass: each value and working principle is described at three levels of ambition. */
export const AMBITION = [
  { value: '0', label: 'Not addressed' },
  { value: '1', label: 'Ambition level 1' },
  { value: '2', label: 'Ambition level 2' },
  { value: '3', label: 'Ambition level 3' },
] as const;

// ---------------------------------------------------------------------------
// Project level (same for every scenario)
// ---------------------------------------------------------------------------

export const PROJECT_FIELDS: FieldDef[] = [
  t('p.country', 'Country', 'Where the building is; national thresholds (NZEB) depend on it.'),
  t('p.location', 'Location / climate zone', 'City or climate zone used for climate data and risks.'),
  yn('p.new_construction', 'Activity is construction of a new building', 'EU Taxonomy activity 7.1 (NACE F41.1, F41.2, F43). Renovation is activity 7.2 and is not covered here.'),
  n('p.nzeb', 'National NZEB primary energy threshold', 'kWh/m²·yr', 'From the national NZEB regulation for this building type (in Slovenia: PURES). The app does not ship national thresholds; enter the value and its source.', 2000),
  yn('p.residential', 'Residential units only', 'The Taxonomy water-appliance criteria do not apply to installations in residential building units.'),
  c('p.levels_stage', 'Level(s) assessment stage', [
    { value: '1', label: 'Level 1 – Conceptual design' },
    { value: '2', label: 'Level 2 – Detailed design and construction' },
    { value: '3', label: 'Level 3 – As-built and in-use' },
  ]),
  n('p.study_period', 'Reference study period', 'years', 'Level(s) indicator 1.2 uses 50 years. Used to express life-cycle GWP per year.', 150),
];

export const SITE_FIELDS: FieldDef[] = [
  yn('p.climate_risk_done', 'Climate risk and vulnerability assessment done', 'Taxonomy DNSH (adaptation), Appendix A: physical climate risks material to the activity are identified for the location and expected lifetime.'),
  yn('p.adaptation_done', 'Adaptation solutions for material risks are in the design'),
  c('p.site', 'Site contamination', [
    { value: 'greenfield', label: 'Not a potentially contaminated site' },
    { value: 'investigated', label: 'Potentially contaminated, investigated (e.g. ISO 18400)' },
    { value: 'not_investigated', label: 'Potentially contaminated, not investigated' },
  ]),
  yn('p.eia_done', 'Environmental impact assessment / screening done where required', 'Taxonomy DNSH (biodiversity), Appendix D.'),
  yn('p.protected_land', 'Built on arable land, greenfield of recognised high biodiversity value, or forest land', 'Answer “yes” if it is: that fails the Taxonomy DNSH criterion.'),
  n('p.grid_2050', 'Grid electricity factor in 2050', 'kg CO₂e/kWh', 'For the decarbonising-grid projection. Leave empty to use only the constant factor.', 5),
];

// ---------------------------------------------------------------------------
// Per scenario
// ---------------------------------------------------------------------------

export const ENERGY_FIELDS: FieldDef[] = [
  n('energy.primary', 'Primary energy demand (PED)', 'kWh/m²·yr', 'From the national energy performance calculation or a simulation. Level(s) 1.1, Taxonomy 7.1.', 2000),
  n('energy.heating_need', 'Energy need for heating', 'kWh/m²·yr', 'ISO 52016-1 or national method, from a simulation.', 2000),
  n('energy.cooling_need', 'Energy need for cooling', 'kWh/m²·yr', undefined, 2000),
  n('energy.delivered', 'Delivered energy', 'kWh/m²·yr', undefined, 2000),
  t('energy.tool', 'Calculation tool / method', 'e.g. PHPP, EnergyPlus, KI Energija, national EPC software.'),
  t('energy.epc_class', 'Energy performance class'),
  yn('energy.as_built_epc', 'As-built energy performance certificate issued'),
  c('energy.airtightness', 'Airtightness and thermal integrity on completion', [
    { value: 'tested', label: 'Tested (blower door + thermography)' },
    { value: 'qc', label: 'Robust, traceable quality control during construction' },
    { value: 'no', label: 'Neither' },
  ], 'Taxonomy 7.1, buildings above 5000 m².'),
  n('energy.n50', 'Airtightness test result n50', '1/h', undefined, 50),
];

export const TAXONOMY_FIELDS: FieldDef[] = [
  yn('tax.gwp_disclosed', 'Life-cycle GWP is disclosed to investors and clients on demand'),
  n('tax.water_tap', 'Wash-hand basin taps and kitchen taps, max flow', 'l/min', undefined, 100),
  n('tax.water_shower', 'Showers, max flow', 'l/min', undefined, 100),
  n('tax.water_wc_full', 'WC full flush volume', 'l', undefined, 50),
  n('tax.water_wc_avg', 'WC average flush volume', 'l', undefined, 50),
  n('tax.water_urinal', 'Urinal flush volume', 'l', undefined, 50),
  n('tax.cdw_recovery', 'Non-hazardous construction and demolition waste prepared for reuse, recycling or recovery', '% by weight', 'Excluding naturally occurring material (category 17 05 04). Also Level(s) 2.2.', 100),
  yn('tax.waste_protocol', 'Waste generation is limited following the EU Construction and Demolition Waste Protocol'),
  yn('tax.design_circularity', 'Design and construction techniques support circularity (ISO 20887 or equivalent)'),
  yn('tax.no_asbestos_svhc', 'No asbestos and no substances of very high concern above thresholds in components and materials'),
  yn('tax.formaldehyde', 'Interior materials emit ≤ 0.06 mg/m³ formaldehyde (test per REACH Annex XVII conditions)'),
  yn('tax.voc', 'Interior materials emit ≤ 0.001 mg/m³ of category 1A/1B carcinogenic VOCs after 28 days (CEN/TS 16516 or ISO 16000-3)'),
  yn('tax.nuisance', 'Noise, dust and pollutant emissions during construction are reduced'),
];

export const LEVELS_FIELDS: FieldDef[] = [
  n('levels.water', 'Use stage water consumption', 'm³/occupant·yr', 'Level(s) 3.1, from a water calculation.', 1000),
  n('levels.cdw', 'Construction and demolition waste generated', 'kg/m²', 'Level(s) 2.2.', 10000),
  yn('levels.adaptability', 'Design for adaptability and renovation assessed', 'Level(s) 2.3 checklist (structure, layout, services).'),
  yn('levels.drainage', 'Sustainable drainage measures in the design', 'Level(s) 5.3 (green roof, retention, permeable surfaces).'),
  yn('levels.value_risk', 'Value creation and risk factors rated', 'Level(s) 6.2 reliability rating of the reported indicators.'),
];

export const COST_FIELDS: FieldDef[] = [
  n('cost.capex', 'Construction cost', '€/m²', undefined, 100000),
  n('cost.opex', 'Operating cost (energy, maintenance, cleaning)', '€/m²·yr', undefined, 10000),
];

export const COMFORT_FIELDS: FieldDef[] = [
  c('comfort.origin', 'Values come from', [
    { value: 'design', label: 'Design target' },
    { value: 'simulation', label: 'Simulation' },
    { value: 'measured', label: 'Measurement in use' },
  ]),
  n('comfort.overheat', 'Time outside the thermal comfort range', '% of occupied hours', 'Level(s) 4.2, against EN 16798-1 category II limits.', 100),
  n('comfort.top_max', 'Maximum operative temperature', '°C', undefined, 60),
  n('comfort.co2', 'CO₂ concentration above outdoor (95th percentile, occupied hours)', 'ppm', 'EN 16798-1 default design values: category I ≤ 550, II ≤ 800, III ≤ 1350 ppm above outdoor.', 10000),
  n('comfort.ventilation', 'Ventilation rate', 'l/s per person', undefined, 100),
  n('comfort.daylight', 'Daylight factor (median over the reference plane)', '%', 'Level(s) 4.3. From a daylight simulation.', 100),
  n('comfort.daylight_target', 'Daylight factor target for this location', '%', 'e.g. the EN 17037 minimum level converted for the site. Without a target the value is shown but not judged.', 100),
  n('comfort.airborne', 'Airborne sound insulation between units (DnT,w or R′w)', 'dB', 'Level(s) 4.4. Higher is better.', 120),
  n('comfort.impact', 'Impact sound level (L′nT,w)', 'dB', 'Lower is better.', 120),
  n('comfort.facade', 'Facade sound insulation (D2m,nT,w)', 'dB', 'Higher is better.', 120),
];

export const ROADMAP_FIELDS: FieldDef[] = [
  n('road.overheat_2050', 'Time outside comfort range with a 2050 climate file', '% of occupied hours', 'Level(s) 5.1. From a simulation with a future weather file.', 100),
  n('road.renov_year', 'Planned renovation year', 'year', undefined, 2100),
  n('road.renov_energy', 'Operational energy reduction from the renovation', '%', undefined, 100),
  n('road.renov_embodied', 'Embodied carbon of the renovation', 't CO₂e', undefined, 1e6),
];

export const NEB_BEAUTIFUL_FIELDS: FieldDef[] = [
  c('neb.b_quality', 'Architectural quality and identity of place', AMBITION),
  c('neb.b_sensory', 'Sensory experience: materials, light, acoustics', AMBITION),
  c('neb.b_public', 'Contribution to public space and landscape', AMBITION),
];
export const NEB_TOGETHER_FIELDS: FieldDef[] = [
  yn('neb.step_free', 'Step-free access to all entrances and common areas'),
  n('neb.accessible_units', 'Accessible or adaptable units', '% of units', undefined, 100),
  n('neb.sessions', 'Participation sessions with future users or neighbours', 'count', undefined, 1000),
  c('neb.t_inclusive', 'Inclusiveness and affordability', AMBITION),
  c('neb.t_shared', 'Shared and community spaces', AMBITION),
];
export const NEB_PRINCIPLE_FIELDS: FieldDef[] = [
  c('neb.w_participatory', 'Participatory process', AMBITION),
  c('neb.w_multilevel', 'Multi-level engagement', AMBITION),
  c('neb.w_transdisciplinary', 'Transdisciplinary approach', AMBITION),
];

/** Climate hazards from Appendix A of the Climate Delegated Act (subset relevant to buildings). */
export const HAZARDS = [
  { key: 'heat', label: 'Heat waves / heat stress', group: 'Temperature' },
  { key: 'cold', label: 'Cold waves and frost', group: 'Temperature' },
  { key: 'wildfire', label: 'Wildfire', group: 'Temperature' },
  { key: 'storm', label: 'Storms (wind)', group: 'Wind' },
  { key: 'drought', label: 'Drought', group: 'Water' },
  { key: 'precipitation', label: 'Heavy precipitation (rain, hail, snow)', group: 'Water' },
  { key: 'flood', label: 'Flood (river, pluvial, coastal)', group: 'Water' },
  { key: 'landslide', label: 'Landslide', group: 'Solid mass' },
  { key: 'subsidence', label: 'Subsidence', group: 'Solid mass' },
] as const;
