import type { RequirementDef } from '../types';

/**
 * Requirement breakdowns of the two embodied-carbon criteria, used by ./embodied-carbon.ts.
 * Wording is ours; the official requirement is in the LEED v5 BD+C rating system (MR section).
 */

export const MRP2_REQUIREMENTS: RequirementDef[] = [
  { id: 'MRp2-quantities', label: 'Material quantities for the structure, enclosure and hardscape', mode: 'automated', evidence: 'Bill of quantities or BIM model imported into CarbonArchitect.' },
  { id: 'MRp2-gwp', label: 'Cradle-to-gate (A1–A3) GWP for every material in scope (GWP per unit × quantity, or LCA software results)', mode: 'automated', evidence: 'Matched EPDs with A1–A3 values. Missing values are never treated as zero.' },
  { id: 'MRp2-units', label: 'Declared units of the GWP data are compatible with the quantities', mode: 'automated' },
  {
    id: 'MRp2-categories',
    label: 'Required material categories present in the project are covered (asphalt, concrete, masonry, structural steel, insulation, aluminium extrusions, structural wood and composites, cladding, glass)',
    mode: 'automated',
  },
  {
    id: 'MRp2-scope',
    label: 'Scope covers structure, enclosure and hardscape, including ancillary structures within the LEED project boundary',
    mode: 'semi_automated',
    evidence: 'Confirmation that the model and bill of quantities cover the full scope, and how hardscape and ancillary structures (e.g. parking) were included, or that the project has none.',
  },
  { id: 'MRp2-hotspots', label: 'Top three embodied-carbon sources identified', mode: 'automated' },
  { id: 'MRp2-strategies', label: 'Project-specific strategies considered for reducing the top three sources described', mode: 'manual', evidence: 'A short narrative per hotspot.' },
];

export const MRC2_REQUIREMENTS: RequirementDef[] = [
  { id: 'MRc2-pathway', label: 'Achievement pathway chosen (whole-building LCA, EPD analysis, or construction-emissions tracking)', mode: 'manual' },
  { id: 'MRc2-baseline', label: 'Baseline scenario defined (whole-building LCA pathway)', mode: 'semi_automated', evidence: 'A baseline variant in this project that represents the reference design.' },
  { id: 'MRc2-proposed', label: 'Proposed design calculated with complete data for the same scope', mode: 'automated' },
  { id: 'MRc2-reduction', label: 'Reduction against the baseline computed on the same scope and life-cycle stages', mode: 'automated' },
  {
    id: 'MRc2-method',
    label: 'Life-cycle stages, service life and additional impact categories required by the chosen pathway are covered',
    mode: 'manual',
    evidence: 'Report from compliant LCA software covering the stages and indicators the pathway requires.',
  },
  {
    id: 'MRc2-epd',
    label: 'Product- or facility-specific EPDs and industry-average benchmarks (EPD-analysis pathways)',
    mode: 'manual',
    evidence: 'Type III EPDs and the benchmark source (e.g. the CLF Material Baselines report) per material category.',
  },
];
