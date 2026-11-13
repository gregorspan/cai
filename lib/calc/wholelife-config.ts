/**
 * Whole-life carbon assumptions (issue #16): component service lives and energy emission factors.
 * The only place these defaults live. Every value names its source; a value without a defensible
 * default is `null` and must be entered by the user (a missing value is never treated as zero).
 */

export const ASSESSMENT_PERIODS = [20, 30, 50, 60] as const;
export const DEFAULT_PERIOD = 50;
export const MAX_PERIOD = 150;

// ---------------------------------------------------------------------------
// Service lives (module B4 replacements)
// ---------------------------------------------------------------------------

const RICS_2017 =
  'RICS professional statement "Whole life carbon assessment for the built environment", 1st ed. (2017), Table 9: Indicative component lifespans';

export type ServiceLifeCategory = {
  key: string;
  label: string;
  /** Years until the component is replaced; null = lasts the whole study period (never replaced). */
  years: number | null;
  source: string;
  /** IFC classes that put a line in this category (elementType, case-insensitive). */
  ifcClasses?: string[];
  /** Regex on the material text (Slovenian, German and English keywords). */
  material?: RegExp;
};

/**
 * Ordered: the first category whose IFC class or material keyword matches wins. RICS 3.5.3 asks
 * for replacements of roof, external walls, windows and doors, finishes, FF&E and services only;
 * everything else (structure, foundations, insulation, screed, …) falls through to `structure`.
 */
export const SERVICE_LIFE_CATEGORIES: ServiceLifeCategory[] = [
  {
    key: 'windows_doors',
    label: 'Windows and external doors',
    years: 30,
    source: `${RICS_2017}: windows and external doors, 30 years`,
    ifcClasses: ['ifcwindow', 'ifcdoor'],
    material: /okn|okensk|vrata|steklo|window|door|glazing|fenster|tür|verglasung/i,
  },
  {
    key: 'curtain_wall',
    label: 'Glazed cladding / curtain walling',
    years: 35,
    source: `${RICS_2017}: glazed cladding/curtain walling, 35 years`,
    ifcClasses: ['ifccurtainwall'],
    material: /curtain wall|pfosten-riegel|steklena fasada/i,
  },
  {
    key: 'roof_covering',
    label: 'Roof coverings and waterproofing',
    years: 30,
    source: `${RICS_2017}: roof coverings, 30 years`,
    material: /hidroizol|bitumen|kritina|strešn|membran|roof cover|dachabdicht|dachdeck|waterproof/i,
  },
  {
    key: 'cladding',
    label: 'Opaque cladding (rain screens, timber panels)',
    years: 30,
    source: `${RICS_2017}: opaque modular cladding, 30 years`,
    material: /fasadna obloga|obloga|cladding|rain ?screen|fassadenbekleidung|verkleidung/i,
  },
  {
    key: 'paint',
    label: 'Paint',
    years: 10,
    source: `${RICS_2017}: wall finishes, paint, 10 years`,
    material: /barva|premaz|paint|anstrich|farbe/i,
  },
  {
    key: 'render',
    label: 'Render and plaster',
    years: 30,
    source: `${RICS_2017}: wall finishes, render, 30 years`,
    material: /omet|render|plaster|putz/i,
  },
  {
    key: 'dry_lining',
    label: 'Internal partitioning and dry lining',
    years: 30,
    source: `${RICS_2017}: internal partitioning and dry lining, 30 years`,
    material: /mavčn|gips|gypsum|plasterboard|drywall|knauf/i,
  },
  {
    key: 'floor_finish',
    label: 'Floor finishes',
    years: 30,
    source: `${RICS_2017}: floor finishes, 30 years`,
    ifcClasses: ['ifccovering'],
    material: /parket|laminat|keramik|ploščic|linolej|tiles|parquet|floor finish|bodenbelag|fliesen/i,
  },
  {
    key: 'structure',
    label: 'Structure and other components',
    years: null,
    source: 'Not in RICS 2017 Table 9 (RICS 3.5.3 reports replacements of roof, facade, windows and doors, finishes, FF&E and services only): assumed to last the whole study period',
  },
];

export const STRUCTURE_CATEGORY = SERVICE_LIFE_CATEGORIES[SERVICE_LIFE_CATEGORIES.length - 1];

// ---------------------------------------------------------------------------
// Operational energy (module B6)
// ---------------------------------------------------------------------------

export const END_USES = ['heating', 'hot_water', 'cooling', 'ventilation', 'lighting', 'other'] as const;
export type EndUse = (typeof END_USES)[number];
export const END_USE_LABELS: Record<EndUse, string> = {
  heating: 'Heating',
  hot_water: 'Hot water',
  cooling: 'Cooling',
  ventilation: 'Ventilation',
  lighting: 'Lighting',
  other: 'Other',
};

export type EnergyCarrierDef = {
  key: string;
  label: string;
  /** kg CO₂e per kWh of delivered energy; null = no defensible default, the user must enter one. */
  kgCo2ePerKwh: number | null;
  source: string;
};

/** IPCC 2006 default CO₂ emission factors for stationary combustion (Vol. 2, Ch. 2, Table 2.2), per kWh (NCV): kg/TJ ÷ 277 777.8. */
const IPCC_2006 = 'IPCC 2006 Guidelines, Vol. 2 Energy, Ch. 2, Table 2.2 (stationary combustion, CO₂ only, net calorific value)';

export const ENERGY_CARRIERS = [
  {
    key: 'electricity',
    label: 'Electricity (Slovenian grid)',
    kgCo2ePerKwh: 0.166,
    source:
      'ARSO environmental indicator "Specific GHG emissions per unit of electricity produced" (EEA data), Slovenia 2023: 166 g CO₂e/kWh. Generation intensity, constant over the study period (no decarbonisation)',
  },
  { key: 'natural_gas', label: 'Natural gas', kgCo2ePerKwh: 0.2020, source: `${IPCC_2006}: 56 100 kg CO₂/TJ` },
  { key: 'heating_oil', label: 'Heating oil', kgCo2ePerKwh: 0.2668, source: `${IPCC_2006}: gas/diesel oil 74 100 kg CO₂/TJ` },
  { key: 'lpg', label: 'LPG', kgCo2ePerKwh: 0.2272, source: `${IPCC_2006}: LPG 63 100 kg CO₂/TJ` },
  { key: 'district_heating', label: 'District heating', kgCo2ePerKwh: null, source: 'Depends on the local network; enter the factor published by your heat supplier' },
  { key: 'biomass', label: 'Biomass (wood, pellets)', kgCo2ePerKwh: null, source: 'Depends on fuel and accounting of biogenic CO₂; enter a factor' },
  { key: 'other', label: 'Other', kgCo2ePerKwh: null, source: 'Enter a factor' },
] as const satisfies readonly EnergyCarrierDef[];

export type EnergyCarrier = (typeof ENERGY_CARRIERS)[number]['key'];
export const ENERGY_CARRIER_KEYS = ENERGY_CARRIERS.map((c) => c.key) as [EnergyCarrier, ...EnergyCarrier[]];

export function carrierDef(key: string): EnergyCarrierDef | undefined {
  return ENERGY_CARRIERS.find((c) => c.key === key);
}
