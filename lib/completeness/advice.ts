/**
 * Plain-language advice per issue type (#23): what is missing, why it is needed, how it can
 * affect the GWP, where to get it and what the user can supply in the app. Deterministic text;
 * the optional LLM explanation (./explain.ts) only rephrases and orders these.
 */
import type { Advice, IssueCode } from './detect';

const ADVICE: Record<IssueCode, Omit<Advice, 'missing'>> = {
  element_not_in_boq: {
    why: 'Only bill-of-quantities lines are calculated; an element without a line adds nothing to the total.',
    effect: 'The total is too low by this element’s whole contribution.',
    where: 'Add the element to the bill of quantities (or re-export it from the design model) and upload a new version.',
    supply: 'source_file',
  },
  element_no_material: {
    why: 'Without a material no EPD can be matched and no carbon can be estimated.',
    effect: 'The element is not counted; its contribution cannot even be estimated.',
    where: 'Assign a material in the design software (IFC material or layer set) and export again, or add a bill-of-quantities line.',
    supply: 'source_file',
  },
  missing_quantity: {
    why: 'Carbon = quantity × GWP factor; without a quantity nothing can be calculated.',
    effect: 'The line is not counted.',
    where: 'Base quantities in the IFC model, the designer’s bill of quantities, or delivery notes.',
    supply: 'quantity',
  },
  missing_thickness: {
    why: 'An area (m²) has to be turned into a volume or mass to match the EPD’s declared unit.',
    effect: 'The line is not counted; the result scales linearly with the thickness.',
    where: 'Construction drawings, the wall/slab type in the IFC model (layer set) or the product data sheet.',
    supply: 'thickness',
  },
  missing_density: {
    why: 'A volume has to be turned into a mass to match an EPD declared per kg or tonne.',
    effect: 'The line is not counted; the result scales linearly with the density.',
    where: 'Product data sheet, the EPD itself, or the designer’s specification.',
    supply: 'density',
  },
  layers_missing: {
    why: 'The row names several materials with thicknesses; one EPD cannot represent all of them.',
    effect: 'The row is calculated with one material for the whole build-up, which can be far off in either direction.',
    where: 'Use “Split into layers” on the Materials tab and confirm the proposed layers.',
    supply: 'layers',
  },
  no_epd: {
    why: 'The GWP factor comes from the matched EPD.',
    effect: 'The line is not counted.',
    where: 'Search Quarry or soda4LCA with “Change EPD”, or upload the manufacturer’s EPD PDF.',
    supply: 'epd',
  },
  match_needs_review: {
    why: 'Low-confidence matches are not counted until a person checks them.',
    effect: 'The line is not counted; its likely value is shown as the range.',
    where: 'Check the proposed EPD against the material on the Materials tab.',
    supply: 'confirm_match',
  },
  gwp_factor_missing: {
    why: 'The matched EPD does not declare the product stage (A1–A3).',
    effect: 'The line is not counted.',
    where: 'Choose another EPD that declares A1–A3, or upload the full EPD.',
    supply: 'epd',
  },
  gwp_factor_incompatible: {
    why: 'The EPD’s declared unit or GWP value cannot be applied to this quantity.',
    effect: 'The line is not counted.',
    where: 'Choose an EPD declared per m³, kg or t (or per m² for the same product thickness).',
    supply: 'epd',
  },
  factor_uncertain: {
    why: 'The value is counted but rests on an unconfirmed match, a generic or old dataset, or a density taken from the EPD.',
    effect: 'The counted value may be higher or lower by the range shown.',
    where: 'Confirm the match, or use a product-specific, valid EPD and the designer’s density.',
    supply: 'confirm_match',
  },
  service_life_missing: {
    why: 'Replacements over the study period (B4) depend on the component’s service life.',
    effect: 'Replacement emissions are missing from cumulative GWP.',
    where: 'Manufacturer data, EN 15978 / national reference service-life tables.',
    supply: 'long_term',
  },
  operational_energy_missing: {
    why: 'Cumulative GWP and the break-even year need the yearly operational energy use (B6).',
    effect: 'Operational emissions are missing; the long-term comparison can change completely.',
    where: 'Energy performance certificate or energy simulation of the design.',
    supply: 'long_term',
  },
  energy_factor_missing: {
    why: 'Energy use has to be multiplied by the supply’s emission factor.',
    effect: 'Operational emissions cannot be calculated.',
    where: 'National grid emission factor or the energy supplier’s declaration.',
    supply: 'long_term',
  },
  stages_missing: {
    why: 'Some EPDs do not declare every life-cycle stage; undeclared stages are “not declared”, not zero.',
    effect: 'A–C totals are lower than the real whole-life value for those stages.',
    where: 'Choose EPDs that declare A4–C4, or report the total as A1–A3 only.',
    supply: 'epd',
  },
  possible_duplicate: {
    why: 'Two rows describe the same element, material and quantity.',
    effect: 'If it is a duplicate, the material is counted twice.',
    where: 'Check the bill of quantities and remove the duplicate row in a new version.',
    supply: 'source_file',
  },
  quantity_mismatch_ifc: {
    why: 'The bill of quantities and the IFC model disagree on the element’s volume.',
    effect: 'One of the two quantities is wrong; the counted value may be off by the difference.',
    where: 'Compare with the model’s base quantities and correct the bill of quantities.',
    supply: 'source_file',
  },
  mixed_units: {
    why: 'The same material is quantified in different units, which hints at inconsistent take-off.',
    effect: 'Some rows may be converted with assumptions or not at all.',
    where: 'Harmonise the units in the bill of quantities.',
    supply: 'source_file',
  },
};

export function adviceFor(code: IssueCode, missingFields: string[]): Advice {
  return { missing: missingFields.join(', '), ...ADVICE[code] };
}
