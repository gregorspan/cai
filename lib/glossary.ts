/**
 * Plain-language definitions for the domain terms used in the UI.
 * The UI keeps the professional term and shows this text on hover/focus (<Term>) and on /help.
 */
export const GLOSSARY = {
  embodied: {
    term: 'Embodied carbon',
    short: 'The greenhouse gases released to make, transport, build with and dispose of building materials, as opposed to the energy used to run the building.',
  },
  co2e: {
    term: 'CO₂e',
    short: 'CO₂ equivalent. All greenhouse gases converted into the amount of CO₂ that would warm the climate equally, so they can be added up. 1 t = 1,000 kg.',
  },
  gwp: {
    term: 'GWP',
    short: 'Global Warming Potential: the climate impact of a material, measured in kg CO₂e. This is the number the app calculates.',
  },
  epd: {
    term: 'EPD',
    short: 'Environmental Product Declaration: an independently checked document from a manufacturer that states the environmental impact of its product, e.g. "1 m³ of this concrete = 250 kg CO₂e".',
  },
  quarry: {
    term: 'Quarry',
    short: 'An online database of EPDs. The app searches it to find a matching EPD for each material.',
  },
  boq: {
    term: 'Bill of quantities',
    short: 'An Excel list of every material in the building and how much of it there is (m³, m² or kg). This is where the quantities come from.',
  },
  ifc: {
    term: 'IFC model',
    short: 'The 3D building model exported from design software (Revit, ArchiCAD…). Optional: it links each material line to a wall, slab or window in the model.',
  },
  gfa: {
    term: 'GFA',
    short: 'Gross floor area in m². Dividing the carbon by it gives kg CO₂e per m², which lets you compare buildings of different sizes.',
  },
  variant: {
    term: 'Variant',
    short: 'One design option of the same building, e.g. a concrete, a brick and a timber version. Each variant has its own bill of quantities.',
  },
  lineItem: {
    term: 'Line item',
    short: 'One row of the bill of quantities: one material layer of one building element.',
  },
  stages: {
    term: 'Life-cycle stages',
    short: 'EN 15978 splits a building\'s life into stages: A1–A3 making the materials, A4–A5 building, B1–B7 use, C1–C4 end of life, D benefits after end of life.',
  },
  a1a3: {
    term: 'A1–A3',
    short: 'Product stage: raw material extraction, transport to the factory and manufacturing. Usually the biggest share, and the one every EPD declares.',
  },
  a4a5: {
    term: 'A4–A5',
    short: 'Construction stage: transport to the site and the building work itself.',
  },
  b: {
    term: 'B1–B7',
    short: 'Use stage: maintenance, repair and replacement of materials while the building is used.',
  },
  c: {
    term: 'C1–C4',
    short: 'End of life: demolition, transport away, waste processing and disposal.',
  },
  d: {
    term: 'Module D',
    short: 'Benefits and loads beyond the building\'s life, e.g. credit for recycled steel. Reported separately and never added to the total.',
  },
  ac: {
    term: 'A–C declared',
    short: 'Sum of all stages from A1 to C4, but only those the EPDs actually declare. A stage an EPD does not declare is left out, not counted as zero.',
  },
  coverage: {
    term: 'Coverage',
    short: 'How many lines of the bill of quantities are included in the total. Lines without a reliable EPD match are left out and listed with the reason.',
  },
  hotspot: {
    term: 'Hotspot',
    short: 'A line that causes a large share of the carbon. Changing hotspots is the fastest way to reduce the total.',
  },
  confidence: {
    term: 'Confidence',
    short: 'How sure the AI is that the EPD fits the material (0–100 %). Below 70 % the match needs your review before it counts.',
  },
  declaredUnit: {
    term: 'Declared unit',
    short: 'The amount of product the EPD values refer to, e.g. 1 m³ or 1 kg. The app converts your quantity into this unit before multiplying.',
  },
  conversion: {
    term: 'Conversion',
    short: 'How your quantity (e.g. m³) was turned into the EPD\'s unit (e.g. kg), for example using the material density.',
  },
  receipt: {
    term: 'Carbon receipt',
    short: 'A file that lists how every kg CO₂e was calculated. Anyone can upload it on the Verify page to check that nothing was changed.',
  },
} as const;

export type GlossaryKey = keyof typeof GLOSSARY;

/** Plain explanation of each match status (Materials tab, status chips). */
export const STATUS_HELP: Record<string, string> = {
  auto: 'Matched automatically with high confidence. Counted in the total.',
  confirmed: 'A person confirmed this EPD. Counted in the total.',
  needs_review: 'The AI is not sure enough, or the units could not be converted. Not counted until you confirm it or pick another EPD.',
  rejected: 'A person rejected this EPD. Not counted.',
  no_match: 'No suitable EPD found. Not counted. Search for one or upload an EPD PDF.',
  uploaded: 'Files imported, matching has not started yet.',
  matching: 'The app is finding an EPD for each material.',
  ready: 'All materials processed. Results are available.',
  error: 'Something went wrong. See the message for details.',
};
