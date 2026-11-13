# Decisions and deviations from the spec

Where the spec could not be followed literally, the simplest working option was chosen and recorded here.

## Inputs

1. **Hackathon files** were in `data/IFC modeli/`; copied to `data/hackathon/` (originals kept).
2. **The BOQ is a per-layer element list, not a classic priced BOQ.** One row per element layer with `GlobalId`, `IfcClass`, thickness, area, volume, density and mass; no code/section/subtotal/unit columns. One line item per row. Quantity = `Prostornina_m3` (m3), else `Povrsina_m2` (m2, windows/doors), else `Masa_kg`. `code` = `Oznaka/Sloj`. The generic header/section/subtotal handling and the LLM column-mapper fallback are implemented and tested on synthetic sheets, but the real files never need them.
3. **Added `line_items.density_kg_m3`, `ifc_global_id`, `element_type`** (not in the spec table). The BOQ states the designer's density per row; conversions m3→kg/t use it first and fall back to the EPD density. The note on every conversion says which one was used.
4. **IFC ↔ line linking uses the BOQ's GlobalId** (exact, 44/44 elements per variant). Token-overlap on material names (threshold 0.5) is the fallback for BOQs without GlobalIds. `ifc_elements.line_item_id` is a single FK but an element has several layers, so it points at the element's primary layer and `ifc_elements.link_method` records how it was linked. Receipts list GlobalIds per line from the BOQ GlobalId plus reverse links.
5. **An IFC that parses but has no building elements** also produces the "BOQ only" warning (web-ifc does not throw on garbage input).
6. **GFA is not in the files** → `projects.gfa_m2` stays null (per-m² values hidden) until entered on the project page or `pnpm seed:demo --gfa <m²>`.

## Quarry / EPDs

7. **`epds.external_id` = `<quarry product id>:<document id>`**: a product can link several documents; the normalizer picks one deterministically (exact > average > reference link, valid, active, declares A1-A3, lowest id on ties).
8. **Scenario modules** (`C4:INC`, `D:REC`, …) without a plain module: the **highest** value is used (conservative: most emissions, least credit) and flagged `scenario_choice` with a note.
9. **`A1-A3` missing but `A1`, `A2`, `A3` printed** → summed in code, flagged `a1a3_summed`.
10. **Density property outside 5–25 000 kg/m³** (Quarry transcribed `2,237 kg/m3` for concrete) is ignored and flagged `density_implausible`. Never corrected by guessing.
11. **Climate block choice:** values printed in the document (`origin: document`) over registry values; `disagrees` → flag `registry_document_disagree`.
12. **Data-quality flags** are stored on `epds.quality_flags` (array) instead of a single flag.
13. **Candidates for `choose_epd`** need declared unit/stages, which `search_products` does not return, so `get_product` is called for each candidate (5 in parallel, cached 1 h in-process).
14. **Offline fallback:** if Quarry fails after retries, matching and the "change EPD" search use EPDs already in the DB; offline matches are not written to `match_cache` (so they are re-matched live later). A banner says "Quarry offline, using cached data".
15. **`epds` from uploaded PDFs** carry `team_id` and `confirmed=false` until the user confirms the extracted values; unconfirmed EPDs are never used in calculations. Quarry EPDs are shared reference data (`team_id` null). `match_cache` is global by normalized material text, as specified; it stores only material-name → public-EPD mappings, no customer quantities.

## LLM (Google Gemini)

16. **The LLM is Google Gemini** (`@google/genai`), not Claude as the spec says, at the user's request. Default model `gemini-3.8-flash` (newest general Flash model the key can access), configurable via `GEMINI_MODEL`. `lib/ai/llm.ts`.
17. **Forced tool calls** use Gemini function calling with `mode: ANY` + `allowedFunctionNames: [tool]`, so the model can only answer by calling that function. Arguments are validated with zod; one retry on invalid arguments or a 429/5xx.
18. Thinking level `LOW` for `make_queries` and the column mapper, `MEDIUM` for `choose_epd`, PDF extraction and the optimizer filter.
19. EPD PDFs are sent as `inlineData` (`application/pdf`, base64).

## Calculation

18. **Totals include `auto` and `confirmed` lines only.** `needs_review` lines (confidence 0.4–0.7 or a failed conversion) are excluded and listed with the reason until confirmed. That keeps unreviewed numbers out of totals.
20. A failed conversion downgrades `auto`/`confirmed` to `needs_review`; `matches.decided_status` keeps the user's/matcher's decision so recalculation is idempotent.
19. **m3 → m2 is not converted** (spec lists it as unsupported). Insulation/membrane EPDs declared per m² therefore end up in `needs_review` with the note "no conversion from m3 to m2"; pick an EPD per m3/kg or upload one.
22. `per_m2` in the receipt is A1-A3 per m² (`per_m2_basis: "A1-A3"`).

## Plans and receipts

20. **Free plan "A1-A3 only"** is applied by stripping other stages before computing (UI, comparison and receipts). Free receipts set `stage_scope: "A1-A3"`, `signed: false`, `signature_note: "unsigned – free plan"` and no HMAC; the verifier compares only A1-A3 for them and reports them as unsigned.
21. **Studio = any team with subscription status `active`/`trialing`** (the starter stores one subscription per team). `getEntitlements(teamId)` in `lib/entitlements.ts` is the single source.
25. The free variant limit (3) counts variants across the team (the free plan has one project anyway).
22. **Receipt download / verify link are capability URLs** (`?r=<id>&k=<sha256>`), so `/verify` works without login. The paid PDF is offered only when the uploaded payload hashes to a stored receipt.
23. **Verification PDF** is rendered by a ~100-line text-only PDF writer (`lib/pdf/simple.ts`) instead of adding a PDF dependency.
28. `pnpm seed:demo --studio` marks the demo team as `trialing` locally so the optimizer can be demoed without Stripe; never use in production.

## Dependencies

29. `xlsx` is installed from the SheetJS CDN (0.20.3); the npm `xlsx@0.18.5` has known advisories and is unmaintained on npm.
30. `zod` bumped `3.24 → 3.25` (MCP SDK imports `zod/v4`); the v3 API used by the starter is unchanged.
31. `web-ifc` is a `serverExternalPackages` entry and its WASM path is set explicitly to `node_modules/web-ifc/` (override with `WEB_IFC_WASM_DIR`).

## Model versions (#17)

32. **Every import is a `model_versions` row.** Creating a variant makes version 1; "Upload new version" on the variant page adds version N+1 with its own line items and IFC elements. Nothing is overwritten: older line items, matches and `results` rows stay. `line_items`, `ifc_elements` and `results` carry `model_version_id`; recalculation supersedes rows only within the latest version (see 41), so older versions' `results` stay current for their own version. The pure rules live in `lib/variants/versions.ts`.
33. **The latest version (highest `version_number`) is the working version.** Matching, recalculation, project totals, the optimizer and receipts use it. Older versions open read-only via `?v=<n>`; the match API refuses edits on their lines (409).
34. **`source_file_name` / `source_file_hash`**: BOQ only → the BOQ name and sha256 of its bytes. BOQ + IFC → `"<boq> + <ifc>"` and sha256 of `"<boq sha256>:<ifc sha256>"`. Variants that existed before migration 0003 are backfilled as version 1 with hash `unknown` (the BOQ bytes were never stored).
35. **One 3D model file per variant**: `variant_models` keeps the latest uploaded IFC only, so the 3D tab is shown for the latest version. Attaching a model to a variant without one does not create a version (quantities are unchanged); it replaces the latest version's elements.
36. **Elements keep their IFC `GlobalId` across versions** (indexed), so a later per-revision diff (#13) can join on it. The diff itself is not built.
37. **The re-imported version is matched again** through the normal match loop; identical material texts hit `match_cache`, so manual confirmations on the previous version are not carried over yet.

## Quantity source

38. **`line_items.source`** (`ifc`, `excel`, `delivery_note`, `invoice`, `manual`) records where a quantity came from (#18). Only `ifc`, `excel` and `manual` are written now; `delivery_note` and `invoice` are reserved for as-built tracking (#14). It is decided from the file the quantities were read from (`inferQuantitySource` in `lib/import/quantity-source.ts`): every import today reads quantities from the BOQ spreadsheet, so new and backfilled rows are `excel`, even when the BOQ was exported from an IFC model (the IFC is only linked for the 3D view and receipts). `ifc` is used when the quantity file is an `.ifc`/`.ifczip`/`.ifcxml`. Migration 0004 backfills with the same rule from `variants.boq_filename`. The engine never reads `source`; it is shown as a badge in the materials table and in the hover evidence.

## Results by storey

39. **Storeys come from `IfcRelContainedInSpatialStructure`** into an `IfcBuildingStorey`; elements contained in a space, or decomposed from another element (`IfcRelAggregates`/`IfcRelNests`), inherit their parent's storey. `ifc_elements.storey_name` / `storey_elevation` (metres, scaled from the SI length unit). In the hackathon models every element sits on one of 4 storeys and matches the BOQ `Etaza` column.
40. **A line item inherits the storey of its linked elements** (BOQ GlobalId plus reverse links, as for receipts). If they span several storeys, its quantity and kg CO₂e are split by element volume when every element has one, otherwise by area, otherwise equally per element. Lines with no element go to "Not linked to model", elements without a storey to "No storey in model", so the storeys always add up to the variant total. Splits and per-storey totals are corrected by a few ulps so they sum back to the input exactly (`lib/calc/storeys.ts`). The chart stacks the A–C stage groups; module D stays separate.

## soda4LCA fallback (#3)

41. **Order Quarry → soda4LCA → local cache.** soda4LCA is used when Quarry is unreachable *or* returns no candidates with GWP data, and only if `SODA4LCA_BASE_URL` is set. The local cache is used only when Quarry is unreachable (as before). Matches made while Quarry is offline are still not written to `match_cache`.
42. **Fixtures come from the EPD International node (`data.environdec.com/resource`), not ÖKOBAUDAT.** On 2026-11-13 `oekobaudat.de` accepted TLS but never answered HTTP requests (timeouts after 150 s, also on `/`). Both nodes run soda4LCA and serve the same ILCD + EPD-extension JSON, so the client and normalizer are node-agnostic; the base URL is configurable.
43. **GWP-total is found by method UUID or by name.** The GWP-total LCIA method UUID differs between datasets (`6a37f984-…`, `a7ea142a-…`), so `GWP-total` in the method name also matches. EN 15804+A1 datasets fall back to their single "Global warming potential (GWP)", flagged `en15804_a1`. Modules marked `ND`/`MND`/empty stay undeclared; `scenario` attributes become `MODULE:scenario` and go through the same deterministic scenario rule as Quarry (8.).
44. **Declared unit from standard ILCD flow-property UUIDs** (Mass → kg, Volume → m3, Area → m2, Length → m, Number of items → pcs). The `flowproperties` endpoint answers 403 on environdec, so it is not fetched. Declared amount = reference exchange amount × the flow's reference flow-property value (the steel EPD declares 1 × 1000 kg). Unknown unit or missing flow → `declared_unit_unsupported`, never guessed.
45. **Density = Mass ÷ Volume flow-property values** when the reference flow declares both; same 5–25 000 kg/m³ guard as Quarry.
46. **`valid_until` = 31 Dec of `dataSetValidUntil`** (ILCD gives only the year); noted on the EPD.
47. **Dataset sub-type** "average dataset" → `link_average`, "generic"/"template" → `generic_dataset`, "representative" → `representative_dataset`.
48. **`epds.source` is a `varchar(20)`**, so `'soda4lca'` needs no migration; only the TypeScript `EPD_SOURCES` list in `lib/db/schema.ts` changed.

## Result ledger

49. **Stored results are append-only, stamped and scoped to a model version.** Every `results` row carries `model_version_id`, `method_version` (`METHOD_VERSION` in `lib/calc/engine.ts`, currently `a1-d/v1`), `calc_version`, the `epd_id` used and that EPD's dataset version (`epd_version` = `epds.fetched_at` at calculation time; EPDs are upserted in place, so `fetched_at` is the version). Recalculation works on the latest version only (`lib/calc/ledger.ts`, pure): it compares that version's current rows per line and stage; unchanged rows stay as they are; changed rows are inserted and the old row gets `is_current = false`, `superseded_at` and `superseded_by` (null if the line no longer counts). Rows of other versions are never read or written by a recalculation, so an older version keeps its own current rows and stays viewable as it was. The three supersession fields are the only columns ever written after insert; values are never updated or deleted. A partial unique index keeps one current row per line and stage; line items belong to one version, so that is also one per version. Rows from before stamping (migration 0006) have `method_version = 'unstamped'` and stay current. Totals, comparisons, optimizer and receipts are computed live by the engine from the latest version's current matches; anything reading `results` must use `is_current` rows of the version it shows (`loadResultLedger(variantId, versionId)`, `totalsFromResults(rows, versionId)`), which is the latest version for totals and comparisons. The evidence card on a kg value shows "calculated with method … on <date>" and up to five earlier results of the same version.

## Full EPD data model (#4)

50. **GWP split per stage.** `epd_stage_values` has nullable `gwp_fossil`, `gwp_biogenic`, `gwp_luluc` next to `gwp_total`. The calculation still uses only `gwp_total`; the split is stored for the biogenic toggle (#7). A split part follows exactly the source keys GWP-total was taken from (same scenario under rule 8, same A1+A2+A3 sum); if any of those keys is missing for a part, that part is null. Stages with no declared part have no split.
51. **Quarry returns the split only when asked.** `get_product` is called with `indicator: [GWP-total, GWP-fossil, GWP-biogenic, GWP-luluc]`, which adds an `indicators` block per document next to `climate` (`climate` is unchanged; checked on all four fixtures, which were re-saved with the split). The split is read from the indicators block with the same `applies_to` and `origin` as the climate table used for GWP-total.
52. **Standard.** soda4LCA: from `complianceDeclarations` ("EN 15804+A2 (EF 3.1)" → `EN 15804+A2`), else from which GWP indicator the dataset has. Quarry does not state it: a declared split means `EN 15804+A2`, otherwise `standard` stays null and the EPD gets `no_gwp_split`. PDF: read by `extract_epd` if printed.
53. **Scheme (programme operator).** soda4LCA: `referenceToRegistrationAuthority`. Quarry: the product's registry source (`sources[].source_id`, e.g. `zag` → ZAG, `kiwa` → Kiwa, `epd_italy` → EPD Italy; unknown ids are stored as-is). `get_document` names the operator too, but its answer is ~340 kB per EPD, so it is not called during matching.
54. **EPD number = `document_code`.** The existing column already holds the registration number from every source, so no `epd_number` column was added.
55. **Reference year and publication date.** soda4LCA: `time.referenceYear` and `publicationDateOfEPD` (epoch ms → ISO date, UTC). Quarry has no reference year; its `valid_from` is the EPD's issue date and is stored as `publication_date`.
56. **Data-quality flags.** Stored at fetch time: `en15804_a1` (no GWP split), `no_gwp_split` (an +A2 or unknown-standard EPD without split values), `gwp_split_inconsistent` (A1-A3 parts do not add up to GWP-total within 5 % / 0.01, or GWP-luluc outweighs GWP-fossil — e.g. Quarry product 6421, where the registry columns look swapped; values are kept as printed), and the existing `link_average` / `generic_dataset` / `representative_dataset` for non-product-specific values. `expired` is recomputed on every read against today (`lib/epd/quality.ts`), so an EPD that expires after it was fetched is shown as expired, and a stored `expired` is dropped when the date says it is still valid.

## Swap recommender: Slovenian suppliers and valid EPDs (#6)

57. **`epds.manufacturer_country`** (ISO alpha-2). Quarry: `company.country` of the product, which `get_product` already returns, so no extra `get_company` call is needed. soda4LCA: ILCD has no manufacturer country, so the production location (`locationOfOperationSupplyOrProduction`) is used; regions such as `RER`/`GLO` give null. PDF: read by `extract_epd` if stated. Migration 0008 backfills cached Quarry and soda4LCA rows from `raw_json`.
58. **Origin filter, default "Slovenian suppliers only".** With "include neighbouring countries" the allowed set is SI, AT, IT, HU, HR. Quarry is searched once per allowed country, SI first (its `country` filter), so local products fill the 12-candidate budget first; the normalized country is then checked again in code (`lib/optimize/origin.ts`). An alternative with an unknown country is excluded while the filter is on. Turning the filter off searches without a country.
59. **Valid EPD only, always on.** Quarry is searched with `epd: valid`, and every candidate is re-checked in code: `valid_until` ≥ today. An EPD with no validity date is excluded too (it cannot be shown to be valid). The panel lists how many candidates were dropped and why.
60. **Transport (A4) is counted only when both sides declare it.** For a material group, A4 is added to both the current and the alternative kg when every line declares A4 with both EPDs; otherwise both are compared on A1-A3. Counting A4 on one side only would penalise the EPD that declares transport. Each swap shows "incl. A4 transport" when it was counted. The savings % is still shown against the variant's A1-A3 total.
61. **Each swap shows** the manufacturer, its country (SI highlighted) and how long the EPD stays valid from the day of the run (`daysValid`), with the exact date on hover.

## Element and layer rows (#2)

62. **`layers` table** (`line_item_id`, `model_version_id`, `ifc_element_global_id`, `layer_index`, `material_text`, `thickness_m`, `quantity`, `unit`, `source`), scoped by model version like `line_items`, with `source` (`ifc` / `excel`) as decided in #18. It also carries `confirmed` and the layer's own EPD match (`epd_id`, `match_status`, `confidence`, `reasoning`) instead of a second `matches` table keyed by layer. Migration 0009 only creates the table; existing line items get no layers.
63. **IFC layers** come from `IfcMaterialLayerSetUsage` / `IfcMaterialLayerSet` on walls, slabs and roofs (thickness scaled to metres): quantity = element area (base quantities) × layer thickness, in m³. They are attached only to a line that is the **only** BOQ row naming that element by GlobalId. The hackathon BOQs already list every layer as its own row (several rows per GlobalId), so they get no IFC layers and nothing is counted twice; their per-layer volumes agree with area × thickness to 4 decimals (tested). IFC layers are read from the model, so they start confirmed. Attaching a model replaces the `ifc` layers of the latest version; Excel splits stay.
64. **Excel build-up rows** ("AB 20 cm + EPS 15 cm + omet 2 cm") are detected in code (two or more thicknesses in the row) and get a **Split into layers** button. The forced tool `split_layers` returns only the material and the thickness *as written*; `lib/layers/layers.ts` parses the thickness and rejects any thickness that is not in the row (each used once). Quantities: row in m² → layer m³ = area × thickness; row in m³ → split in proportion to thickness, corrected to sum back exactly. Rows in other units are not split. The proposal is stored unconfirmed and is never calculated until the user confirms it; confirming removes the row's own match.
65. **A line with confirmed layers is matched and calculated per layer.** Each layer is matched like a line (same `match_cache`, grouped with lines of the same material) and computed by the same engine code; the line's stage values are the sums of its layers. The line is counted only when every layer is counted, otherwise it is excluded with the first failing layer's reason. Lines without layers go through the old code path unchanged (golden and receipt snapshots unchanged), so `CALC_VERSION` stays 1.1.0. Stored `results` stay one row per line and stage: a layered line's rows carry the layer sum with `epd_id` null (each layer's EPD is on the `layers` row).
66. **Receipts list a layered row as one line per layer** with an optional `layer` block (index, material, thickness, quantity, unit); the verifier recomputes such a line from the layer quantity and still checks `line_item.quantity` against the BOQ row.
67. Not done yet: choosing another EPD or uploading a PDF for a single layer (only confirm/reject of the proposed EPD; remove the layers to fall back to the row), and the optimizer skips layered rows.

## Uncertainty with Monte Carlo (#8)

68. **Defaults live in `lib/calc/uncertainty.ts`** as half-widths: quantity ±5 % from IFC, ±10 % from Excel, ±10 % manual, ±5 % for the reserved `delivery_note` / `invoice` sources (measured as-built quantities, not in the issue); EPD values ±10 % product-specific, ±20 % industry average, ±30 % generic; density and thickness ±5 %. A line without a known source gets the Excel range.
69. **EPD data-quality class from the #4 flags:** `generic_dataset` or `representative_dataset` → generic, `link_average` → industry average, anything else → product-specific. Other warning flags (`expired`, `en15804_a1`, …) do not widen the range.
70. **The `/settings/uncertainty` override is stored in a cookie (per browser), not in the database.** The ranges only change the displayed bands and the pairwise shares; stored results, totals and receipts never depend on them, so a per-browser preference is enough and no migration is needed. The cookie holds a validated partial override (0–95 % per range) merged onto the defaults; an unreadable cookie gives the defaults. A team-wide setting would need a column on `teams`.
71. **Triangular distribution, symmetric, mode = the stated value.** Every uncertain input is multiplied by a factor on [1 − h, 1 + h]. One factor per EPD scales all its stage values together (they come from the same dataset). Density and thickness are perturbed on the line, the layer and the EPD; they only change the result when the unit conversion uses them.
72. **Seeded, counter-based draws.** The factor for an input in run *r* is a hash of (seed, *r*, input key), so the same seed gives the same result, and a variant's band does not change when other variants are added. Inputs shared between variants are keyed by the EPD (its id, else source + external id): an EPD used in two variants, or on several lines, gets the same draw in each run. Quantities, line densities and thicknesses are per line (and per layer), so they are independent. Default seed 1, N = 5,000.
73. **The engine is reused, not re-implemented.** Each run builds perturbed lines and passes them to `computeLine`; stage values are summed in the same order as `computeVariant`, so with every range at zero each run equals the deterministic total exactly (tested). The engine never reads the quantity source (#18 test), so the sources are passed to `runMonteCarlo` next to the lines.
74. **The set of counted lines is fixed by the deterministic calculation.** A run only changes values: a line excluded in the deterministic result (needs review, no EPD, implausible) is never counted, and a counted line stays counted even if a draw would push it over the plausibility guard.
75. **Output:** median, mean and P5–P95 (linear interpolation) for A1–A3, A–C and each stage group. The comparison chart keeps the bar at the calculated value and draws the P5–P95 band as an error bar; the table lists median and range. Pairwise: share of runs in which variant X is strictly lower than Y (ties count for neither), shown as "X is lower than Y in N % of 5,000 runs (A1–A3)", plus the A–C share on plans with all stages.
76. **Calculated on page view, not stored.** The runs take roughly 0.5 s per variant of ~130 lines; they run inside `<Suspense>` so the rest of the project page is shown first. Monte Carlo results are not written to `results` or receipts.
