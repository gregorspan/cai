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

## EPD data model (#4)

50. **New EPD metadata is nullable and never feeds a calculation.** `epds` gets `scheme` (program operator), `epd_number`, `standard` (`EN 15804+A1` / `EN 15804+A2`), `reference_year`, `publication_date` and `specificity` (`specific` / `average` / `generic`); `epd_stage_values` gets `gwp_fossil`, `gwp_biogenic`, `gwp_luluc` next to `gwp_total`. The engine, `quality_flags` and receipts are unchanged, so golden and receipt snapshots stay the same. Migration 0007 backfills `epd_number` from `document_code`.
51. **Quarry mapping.** `scheme` comes from the registry the product was read from (`sources[].source_id`: `kiwa` → Kiwa-Ecobility Experts, `zag` → ZAG, `epd_italy` → EPDItaly, ...; `programOperatorLabel` in `lib/epd/quality.ts`), or from a document `operator` field when Quarry sends one. `epd_number` = document `code`. `publication_date` = document `valid_from` (an EPD is valid from its issue date). `specificity`: `link_kind` `exact` → specific, `average` → average, otherwise null. The captured `get_product` answers carry only `GWP-total`, so `standard`, `reference_year` and the GWP split stay null for them; the normalizer reads `GWP-fossil` / `GWP-biogenic` / `GWP-luluc` rows when a climate block has them, with the same module keys as GWP-total (same scenario, same A1+A2+A3 sum). Requesting those indicators from Quarry (`indicator` argument) is left until a live answer has been captured as a fixture.
52. **`standard` is only set from evidence:** an explicit standard text (parsed by `parseEn15804`), or a printed GWP split, which exists only under +A2. No split does not mean +A1, so it stays null.
53. **Data-quality warnings** (`epdDataQuality` in `lib/epd/quality.ts`, pure, works on any normalizer's output or a stored row): EN 15804+A1 (no GWP split), expired (`valid_until` before today, computed at display time, not at fetch time), and generic rather than product-specific (`specificity` average/generic; for rows without it, source `fallback` or the `link_average` / `link_reference_product` / `generic_dataset` flags; likewise the `en15804_a1` flag counts as +A1 when `standard` is null). They are shown as ⚠ badges on matched EPDs, search results and the PDF confirm step, and passed to the matching prompt as `data_quality`; they never exclude an EPD.
54. **`extract_epd`** also asks for `program_operator`, `standard`, `reference_year`, `publication_date`, `specificity` and per-module `gwp_fossil` / `gwp_biogenic` / `gwp_luluc`. The new fields are optional in the zod schema, and `extractedMetadata` normalises them in code (operator label, amendment, year 1990–2100, ISO date, known specificity only).
55. **soda4LCA mapping.** `scheme` = `referenceToRegistrationAuthority` (e.g. The International EPD System), `epd_number` = `registrationNumber`, `standard` from the compliance declarations (`EN 15804+A2 (EF 3.0)`), else from which GWP indicator was found (decision 52), `reference_year` = `time.referenceYear`, `publication_date` = `publicationDateOfEPD` (epoch ms, as a UTC date), `specificity` from the dataset sub-type (specific / average / generic or template; representative → null). The split comes from the GWP-fossil / -biogenic / -luluc LCIA results, read with the same module keys as GWP-total; only for +A2 datasets.
