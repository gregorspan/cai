# BREEAM Materials — source reconciliation

Status on 14 November 2026. Catalog version `breeam-int-nc-7.1-materials/research-2026-11-14` (`lib/certification/breeam/catalog.ts`).

**Summary.** No Materials rule in the app is verified for BREEAM International New Construction v7.1. Points, thresholds and weights are not used for scoring. The app shows data readiness and evidence readiness only.

## Sources and what was actually checked

| Id | Source | Status in the app | Checked in this work |
|----|--------|-------------------|----------------------|
| S1 | breeam.com V7.1 downloads + V7 FAQ | `CURRENT_OFFICIAL_GUIDANCE` | Public pages read on 14 Nov 2026. The FAQ calls V7.1 "a minor, targeted update" to V7. It lists changes to Man 01, Man 04, energy credits, specialist qualifications and clarified guidance; Materials is not mentioned. No release date is given. The full manual is behind BREEAM Projects login or a request form. **The team does not have it.** |
| S2 | BREEAM Knowledge Base: GN51 page, Mat 01 / Mat 03 sections, KBCN1916 | `CURRENT_OFFICIAL_GUIDANCE` | KB pages read. GN51 "Guidance on LCA and embodied carbon calculations for Mat 01 in BREEAM V7" (KBCN1684) is at v1.1, 28 Oct 2026. KBCN1916 "Submission of LCA evidence" (25 Sep 2026): the platform tables were removed; teams upload the LCA results Excel from approved LCA software and confirm per life-cycle stage. The fields shown are GWP biogenic A1–3 and B5 sequestered, GWP total A1–5, B1–5, C1–4, and module D. Benchmark credits use the total of the last completed stage. Mat 01 KB entries: benchmark clarification (Jan 2026), modified planning applications (Jul 2026), similar/multiple buildings under GN20 (Apr/Jul 2026), third-party verifier definitions (Oct 2025, Sep 2026). Mat 03 KB entries: GN18, GN24 (2017), legal timber examples (2017), broken chain of custody (Dec 2025), bamboo/cork (Aug 2025), post-construction evidence (2023), reused in situ (Sep 2026). **The GN51 PDF itself was not read.** |
| S3 | BRE Global V7.0.0 pre-release for feedback (31 Jul 2024, 384 pp.) | `OFFICIAL_PRE_RELEASE_REFERENCE` | **Not re-read in this work.** Page ranges and credit maxima (Mat 01 7, Mat 02 1, Mat 03 4 + exemplary, Mat 04 1, Mat 05 1) come from the specification (v2.0). |
| S4 | SD6073 V7.0.0 (16 Jul 2025, 430 pp.), hosted by a third party | `THIRD_PARTY_UNVERIFIED` | **Not accessed** (login and copyright). The Mat 02 parameters (threshold 20, cap 4 per category, weights 0.5 / 0.75 / 1.5) come from the specification. |
| S5 | Official v7.1 manual, addendum or assessor rule sheet | would be `VERIFIED_FOR_V7_1` | Not available. |

## Pre-release 2024 vs third-party 2025

As summarised in the specification. The underlying documents were not re-read here.

- **Issue catalog.** Both list Mat 01–05 with the same names. The KB section titles confirm the names of Mat 01 and Mat 03 independently. The names of Mat 02, Mat 04 and Mat 05 rest on S3/S4.
- **Mat 01.** Same maximum for fully fitted buildings (7). The 2025 text describes four achievement groups: early design LCA, technical design LCA, post-construction LCA, and benchmark comparison. KBCN1916 (2026) changes how evidence is submitted (Excel upload instead of platform tables). This is reflected in the `lca-results` evidence slot.
- **Mat 02.** Both give 1 credit. Only the 2025 text gives the calculator details. These are implemented solely as the research calculator, which is off by default. The mapping of the three weights to the three EPD kinds follows the order in the specification and is **unconfirmed**.
- **Mat 03 / 04 / 05.** Maxima agree (4 + exemplary / 1 / 1). Route 1 / Route 2 (Mat 03) are recorded as historical concepts and are not modelled.

If two sources give different values for the same rule, `reconcileReference()` marks it `UNVERIFIED_OR_CONFLICTING`. It is tested with a synthetic conflict. The values recorded today do not conflict, but they were not independently re-read.

## What GN51 and the Knowledge Base allow the app to do

- Report Mat 01 by life-cycle stage (A1–A5, B1–B5, C1–C4, with module D separate) and ask for the LCA results export from the LCA tool. CarbonArchitect is **not** an approved BREEAM LCA tool, and the app says so.
- Use the Mat 03 KB to define evidence slots: timber legality, procurement plan, certificates, and post-construction purchase records.

## Unknown for v7.1

- Whether any Materials credit maxima, thresholds, minimum standards or Mat 02 parameters changed in v7.1. The FAQ does not mention Materials, but that is not proof that nothing changed.
- National category weightings for Slovenia and assessment-type applicability.
- Approved LCA tools and recognised benchmarks for the project's country and building type.
- The current GN18 scheme recognition table for Mat 03.

## Production vs research-preview vs blocked

| Feature | Mode |
|---------|------|
| Mat 01 coverage matrix, GIA normalisation, hotspots, scope / conversion checks | Production (data readiness, from the existing engine) |
| Mat 02 product ↔ EPD inventory, validity at specification, duplicates, classification | Production (data readiness) |
| Mat 03 timber detection, procurement / certificate inventory | Production (evidence readiness; always needs review) |
| Mat 04 checklist, Mat 05 phase timeline and variant comparison | Production (evidence readiness) |
| Mat 02 V7.0 research calculator | Research preview, off by default, labelled "indicative reference EPD points (historical v7)" |
| Historical credit maxima | Information only, shown in a separate grey box, never summed |

**Blocked from scoring:** every issue credit, any Materials or overall BREEAM total, the weighted score (`weightedScore()` always returns `available: false`), rating forecasts, minimum standards, and exemplary or innovation credits.

## Upgrading a rule to verified v7.1

1. Get the official v7.1 manual or addendum (S5) through the licensed route.
2. For each value, compare it with the catalog entry and record the comparison in this file: page, old value, new value.
3. Change only that entry's provenance to `prov(code, 'S5', pages, date)` and bump `BREEAM_CATALOG_VERSION`.
4. Only then add a scoring adapter behind a flag, with tests built from the manual's examples.
5. Stored history keeps the catalog version it was evaluated with (`assessment_history.catalog_version`), and reports are generated on demand. Earlier exported reports and history entries are never rewritten.
