# Feature: BREEAM Materials Intelligence — Mat 01–05 readiness (BREEAM International NC v7.1, research preview)

## Goal

Add a BREEAM Materials workspace inside Certification Intelligence. For a given project it answers five questions about Mat 01–Mat 05:

- What does each issue aim for?
- What can CarbonArchitect already supply (IFC/BOQ quantities, EPDs, GWP by module, variants)?
- What is missing, partial or only declared?
- Which actions would move each issue forward?
- How does a material or variant change affect the evaluation?

It is **not** a BREEAM assessment. No credits, no weighted score and no rating forecast are produced, because the v7.1 technical manual has not been reviewed.

Navigation: Certification → **BREEAM Materials (research preview)** tab (`/projects/:id/certification?scheme=breeam`).

## Research and source gaps

See `docs/certification/breeam/BREEAM_SOURCE_RECONCILIATION.md`.

- S1 (official V7.1 pages) and S2 (GN51 v1.1 KB page, Mat 01/03 KB entries, KBCN1916) were read. The GN51 PDF was not.
- S3 (2024 pre-release) was not re-read. S4 (2025 third-party text) was not accessed. Their values come from the specification and carry `OFFICIAL_PRE_RELEASE_REFERENCE` / `THIRD_PARTY_UNVERIFIED` status.
- Unknown for v7.1: Materials credit values, minimum standards, Mat 02 parameters, Slovenian weightings, approved LCA tools and benchmarks, and the GN18 recognition table.

## Architecture

See `docs/certification/breeam/BREEAM_REUSE_AND_GAPS.md`.

- Reuses the certification tables from #50/#51 (no migration), the evidence validation and storage, owner review, the history log and the GWP engine.
- Has its own evaluator (`lib/certification/breeam/evaluate.ts`), catalog with provenance (`catalog.ts`), Mat 02 inventory and research calculator (`mat02.ts`), service, routes and report.
- LEED scoring is untouched.
- Three independent dimensions per issue: data readiness, evidence readiness, and rule status (always `RULE_NOT_VERIFIED`). `officialCreditAward` and `officialWeightedScore` are always null.

### API (existing route style, team-scoped)

- `GET /api/certification/breeam`: versions, issues, sources, research ruleset
- `GET|POST|PATCH /api/projects/:id/certification/breeam`: overview / create / context, target and variants. `GET ?variant=` runs a what-if and stores nothing.
- `GET|PATCH /api/projects/:id/certification/breeam/issues/:code`: issue detail / declarations (zod per issue)
- `GET|POST /api/projects/:id/certification/breeam/evidence`: upload, declaration, or link of LEED evidence
- `GET|PATCH /api/projects/:id/certification/breeam/evidence/:eid`: download / owner review
- `GET /api/projects/:id/certification/breeam/report?format=xlsx|json`

## Milestones

- [x] Phase 0: reconnaissance, reuse/gaps doc
- [x] Phase 1: source reconciliation (partial: S3/S4 not re-read), this issue
- [x] Phase 2: catalog with provenance, context, evaluator adapter, evidence, history
- [x] Phase 3: Mat 01 coverage matrix, GIA, stage, assumptions, hotspots, scope and conversion checks
- [x] Phase 4: Mat 02 EPD coverage explorer; research calculator off by default
- [x] Phase 5: Mat 03 timber, procurement and certificates; Mat 05 phase timeline and variant comparison
- [x] Phase 6: Mat 04 durability checklist
- [x] Phase 7: XLSX/JSON readiness report, tests
- [ ] Apply migration 0012 locally and click through with demo data
- [ ] Action done/dismissed state (reuse `certification_actions`)
- [ ] PDF report; LLM explanation grounded in the computed overview
- [ ] Verify rules against the official v7.1 manual (S5) before any scoring

## Acceptance criteria

- The five issues show the correct codes and names, plus aim, evidence slots, readiness, actions and sources.
- No v7.1 credit, total, weighted score or rating prediction is shown. The target rating is labelled as an aspiration.
- Every reference value carries provenance. None is `VERIFIED_FOR_V7_1`. Reference values appear separately from readiness and are never summed.
- Mat 01: module coverage by building part, GIA required for normalisation (GFA is not used), D separate, missing values are not zero, conversions are not guessed.
- Mat 02: product ↔ EPD inventory with validity at specification, duplicates and team classification. The research calculator is off by default and labelled "indicative reference EPD points (historical v7)".
- Mat 03: timber legality is never passed automatically. Certificates without a document are declarations.
- Mat 04 / Mat 05: evidence workflows. Lower mass does not mean compliance. Structural changes need engineer approval.
- A LEED evidence file can be linked to BREEAM with no re-upload and separate review.
- The existing app and LEED tests keep passing.

## Testing

`tests/breeam-materials.test.ts` covers the spec §16 scenarios with synthetic data. Run it with `pnpm test`, together with `pnpm typecheck`, `pnpm lint` and `pnpm build`.
