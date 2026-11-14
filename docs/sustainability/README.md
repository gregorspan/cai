# Sustainability beyond carbon (#47, #57–#63)

One page per project, `/projects/[id]/sustainability`, with eight tabs. Every number comes from the pure, tested code in `lib/sustainability/`. The page runs the same code in the browser, so values update while you type. The API uses it to recompute stored data.

| Tab | Issue | What it does | Code |
|---|---|---|---|
| Overview | #62 | Integrated scenario dashboard: LCA, Level(s), NEB, energy, comfort and cost metrics side by side. Each metric shows unit, source and data quality, with the best value marked and a "why" sentence. Shows trade-offs, NEB conflicts and focus objectives. There is no overall score. Optional AI investor summary, with numbers checked against the facts. | `dashboard.ts`, `explain.ts` |
| EU Taxonomy | #47 | Activity 7.1 pre-assessment. Eligibility is kept separate from alignment. Covers substantial contribution (PED ≥ 10% below NZEB, as-built EPC, airtightness and life-cycle GWP above 5000 m²), DNSH (adaptation, water, circular economy, pollution, biodiversity) and minimum safeguards (not assessed: company level). Statuses: Passed / Failed / Missing data / Not applicable / Not assessed. Lists missing documents with the reason each is required. | `taxonomy.ts` |
| Level(s) | #57 | All 16 indicators in 6 macro-objectives. Statuses: calculated / reported / partially assessed / unavailable, each with source, unit, method and what is missing. Indicator 1.2 reuses the LCA. | `levels.ts` |
| NEB | #58 | Sustainable, Beautiful and Together. Measured values are separate from the design team's qualitative ambition levels and working principles. Includes a design decision log and environment-vs-experience conflicts. No NEB score. | `neb.ts` |
| Energy | #59 | ISO 6946 U-values of envelope build-ups, taken from IFC layer sets or BOQ rows sharing a GlobalId. λ comes from the user, then IFC `Pset_MaterialThermal`, then ISO 10456. Insulation and masonry have no default. Also: ΣU·A, before/after material replacement, limitations (thermal bridges, inhomogeneous layers, ground contact), imported simulation results. Energy demand is never estimated from EPD data. | `thermal.ts` |
| Comfort | #60 | Overheating, CO₂ (EN 16798-1 categories), ventilation, daylight against a target, acoustics. Values come from simulation or measurement only. The aggregated occupant survey is kept separate. | `comfort.ts` |
| Circularity | #61 | Recycled content, reusable and recyclable kept apart. Also reversible connections (ISO 20887), RICS service lives and replacements, EPD module D, C&D waste. Each value is marked documented or assumption. | `circularity.ts` |
| 2050 | #63 | Embodied vs operational carbon, kept separate. Operational intensity until 2050 under a constant and a decarbonising grid (uncertainty band), compared with a user-supplied pathway (e.g. CRREM; none bundled, licence). Also: on-site fossil fuels (ZEB), climate hazards, future overheating, renovation scenario, binding vs voluntary frameworks. | `roadmap.ts` |

## Data

- `projects.sustainability` and `variants.sustainability` (jsonb, migration `0014_sustainability`). Schemas are in `lib/sustainability/inputs.ts`. Empty values are dropped on save, so missing is never stored as zero.
- `ifc_elements.thermal_transmittance` and `ifc_elements.material_layers` are filled on IFC import when the model has the data. The hackathon models have none.
- Operational energy is reused from the whole-life page (`variant_energy`).

## Sources

- Regulation (EU) 2020/852; Delegated Regulation (EU) 2021/2139 Annex I 7.1, as amended by (EU) 2023/2485.
- Level(s): https://green-forum.ec.europa.eu/green-business/levels/quick-introduction-levels_en
- New European Bauhaus Compass: https://new-european-bauhaus.europa.eu/tools-and-resources/use-compass_en
- EPBD recast (EU) 2024/1275 (ZEB 2028 public / 2030 all new buildings, transposition 29 May 2026).
- ISO 6946:2017 Table 7, ISO 10456:2007 Table 3, EN 16798-1 Annex B, ISO 20887, RICS 2017 Table 9.

All results are preliminary self-assessments. They are not a Taxonomy alignment statement, Level(s) certification or NEB label. Check thresholds against the latest consolidated legal texts before use.
