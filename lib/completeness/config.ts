/**
 * Missing data detection and GWP impact prioritisation (#23): every criterion in one place.
 *
 * The reference ranges below are SCREENING values. They are used only to rank missing data and to
 * show a plausible lower–upper range for what is not counted yet. They are never added to the
 * calculated total and never replace an EPD. Where no documented range fits, the impact stays
 * "unknown" (and an unknown impact is never low priority).
 */

export type Priority = 'high' | 'medium' | 'low';
export const PRIORITY_ORDER: Record<Priority, number> = { low: 0, medium: 1, high: 2 };

/** Reference used for every range below (A1-A3, GWP-total, kg CO₂e per kg of material). */
export const REFERENCE_SOURCE =
  'ICE Database v3.0 (Circular Ecology / University of Bath, 2019), A1-A3 typical values, widened to a screening range';

export type MaterialCategory = {
  key: string;
  label: string;
  /** Matched against the material text (sl / en / de). The first category that matches wins. */
  match: RegExp;
  /** A1-A3 kg CO₂e per kg [low, high]; null = no documented range (impact stays unknown). */
  kgCo2ePerKg: [number, number] | null;
  /** Typical density [low, high] kg/m³, used only when the line states none. */
  densityKgM3: [number, number] | null;
  /** Optional A1-A3 kg CO₂e per m² [low, high] for products quantified by area without thickness. */
  kgCo2ePerM2?: [number, number] | null;
  /** How the range was derived, shown with the estimate. */
  note?: string;
};

/** Order matters: more specific categories first (e.g. rebar before concrete, window frame before timber). */
export const MATERIAL_CATEGORIES: MaterialCategory[] = [
  { key: 'rebar', label: 'Reinforcing steel', match: /armatur|rebar|betonstahl|\bb500/i, kgCo2ePerKg: [0.4, 2.0], densityKgM3: [7850, 7850], note: 'electric-arc (recycled) to blast-furnace route' },
  { key: 'window_frame', label: 'Window or door frame', match: /okvir|frame|rahmen|vrata|door|tür/i, kgCo2ePerKg: null, densityKgM3: null, note: 'complete units differ too much for a screening range' },
  { key: 'glazing', label: 'Glazing', match: /steklo|glass|glazing|verglas/i, kgCo2ePerKg: [1.2, 1.7], densityKgM3: [2500, 2500], kgCo2ePerM2: [36, 85], note: 'per m²: 12–20 mm of glass × 2500 kg/m³ × ICE flat glass 1.2–1.7 kg CO₂e/kg' },
  { key: 'wood_fibre', label: 'Wood-fibre insulation', match: /vlaknena izolacija|wood ?fib|holzfaser/i, kgCo2ePerKg: [-1.5, 0.7], densityKgM3: [40, 250], note: 'GWP-total incl. biogenic carbon' },
  { key: 'eps', label: 'EPS insulation', match: /\beps\b|ekspandiran/i, kgCo2ePerKg: [2.5, 4.5], densityKgM3: [15, 35] },
  { key: 'xps', label: 'XPS insulation', match: /\bxps\b|ekstrudiran/i, kgCo2ePerKg: [3.0, 9.0], densityKgM3: [25, 45], note: 'upper end: HFC-blown products' },
  { key: 'mineral_wool', label: 'Mineral wool', match: /kamena volna|steklena volna|mineral ?wool|rock ?wool|glass ?wool|mineralwolle/i, kgCo2ePerKg: [1.0, 1.9], densityKgM3: [20, 200] },
  { key: 'gypsum', label: 'Gypsum board / plaster', match: /mavč|gips|gypsum|omet|plaster|putz/i, kgCo2ePerKg: [0.1, 0.45], densityKgM3: [700, 1800] },
  { key: 'screed', label: 'Screed / mortar', match: /estrih|screed|malta|mortar|mörtel/i, kgCo2ePerKg: [0.12, 0.25], densityKgM3: [1800, 2200] },
  { key: 'concrete', label: 'Concrete', match: /beton|concrete/i, kgCo2ePerKg: [0.08, 0.25], densityKgM3: [2200, 2500] },
  { key: 'brick', label: 'Brick / clay block', match: /opek|opeč|brick|ziegel|glinen/i, kgCo2ePerKg: [0.15, 0.35], densityKgM3: [600, 1900] },
  { key: 'aluminium', label: 'Aluminium', match: /alumin/i, kgCo2ePerKg: [2.0, 17.0], densityKgM3: [2700, 2700], note: 'recycled to primary' },
  { key: 'steel', label: 'Structural steel', match: /jeklo|steel|stahl/i, kgCo2ePerKg: [0.6, 2.5], densityKgM3: [7850, 7850] },
  { key: 'timber', label: 'Timber', match: /\bles\b|lesen|lesena|lepljen|clt|timber|wood|holz|macesen|smrek/i, kgCo2ePerKg: [-1.7, 0.5], densityKgM3: [400, 650], note: 'GWP-total incl. biogenic carbon' },
  { key: 'bitumen', label: 'Bitumen membrane', match: /bitum|membran/i, kgCo2ePerKg: [0.3, 3.0], densityKgM3: [1000, 1300] },
  { key: 'tiles', label: 'Ceramic tiles', match: /keramič|ploščice|\btile|fliesen/i, kgCo2ePerKg: [0.5, 1.0], densityKgM3: [1800, 2400] },
  { key: 'gravel', label: 'Gravel / sand', match: /\bprod(ec|ca)?\b|gramoz|gravel|kies|pesek|\bsand\b/i, kgCo2ePerKg: [0.002, 0.03], densityKgM3: [1500, 2200] },
  { key: 'plastic_foil', label: 'Plastic foil / PVC', match: /folij|foil|\bpe\b|polietilen|\bpvc\b/i, kgCo2ePerKg: [2.0, 4.0], densityKgM3: [900, 1400] },
];

/** Element types that carry the structure; an unknown impact on them is high priority. */
export const STRUCTURAL_ELEMENT = /ifc(wall|slab|beam|column|footing|roof|pile|stair|plate|member)|wall|slab|beam|column|foundation|temelj|stena|zid|plošča|steber|nosilec|streha/i;

export const PRIORITY_RULES = {
  /** Potential effect ≥ this share of the counted total → high. */
  highShare: 0.05,
  /** Potential effect ≥ this share → medium; below → low. */
  mediumShare: 0.01,
  /** An unknown impact on a structural element is high, on anything else medium. Never low. */
  unknownStructural: 'high' as Priority,
  unknownOther: 'medium' as Priority,
};

/**
 * Relative uncertainty of a counted value, by reason. The largest applicable one is used:
 * range = counted × (1 ± u). Screening assumptions, tune here.
 */
export const FACTOR_UNCERTAINTY: Record<string, number> = {
  /** Matched by the AI and not confirmed by a person: the EPD may be the wrong product. */
  unconfirmed_match: 0.3,
  /** Density taken from the EPD instead of the bill of quantities. */
  density_from_epd: 0.1,
  expired: 0.1,
  en15804_a1: 0.1,
  no_gwp_split: 0.05,
  gwp_split_inconsistent: 0.2,
  link_average: 0.2,
  generic_dataset: 0.2,
  representative_dataset: 0.15,
};

/** Minimum priority per issue type, applied after the share rule (never lowers a priority). */
export const MIN_PRIORITY: Partial<Record<string, Priority>> = {
  operational_energy_missing: 'high',
  energy_factor_missing: 'high',
  service_life_missing: 'medium',
  layers_missing: 'medium',
  stages_missing: 'medium',
  possible_duplicate: 'medium',
  mixed_units: 'medium',
  quantity_mismatch_ifc: 'low',
};

export const CONSISTENCY = {
  /** BOQ m³ for an element vs its IFC volume: flag when they differ by more than this share. */
  ifcVolumeTolerance: 0.1,
};

export const COMPARISON = {
  /** Variants whose verified-GWP share differs by more than this many percentage points get a warning. */
  verifiedShareGapPct: 25,
};
