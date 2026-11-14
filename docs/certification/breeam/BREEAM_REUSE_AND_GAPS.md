# BREEAM Materials — reuse and gaps

## Repository reconnaissance (Phase 0)

- **Stack:** Next.js 15 App Router, Drizzle + Postgres, team-scoped auth (`lib/auth/team.ts`), vitest.
- **LEED Certification Intelligence** is not on `main`. It is in open PR #51 (`feat/certification-intelligence`), stacked on the schema PR #50 (`feat/certification-schema`, migration 0012). This work is stacked on #51 and does **not** change LEED scoring, catalog or routes. The only LEED file touched is the "not available" text for BREEAM in `lib/certification/catalogs/index.ts`.
- The local development database does not have migration 0012 yet, so the module was not exercised against a live DB.
- **Project data:** projects (`gfa_m2` is GFA, **not** GIA), variants → model versions → line items (IFC/BOQ, `element_type` = IFC class) → matches → EPDs (`scheme` = programme operator, `standard`, `document_code`, `valid_until`, `publication_date`, `category`). EPD data comes from Quarry, soda4LCA or uploaded PDFs. Demo projects use example data.
- **GWP engine:** `computeForVariant` → `VariantResult`, with per-line stages A1-A3…D, declared stages, conversions, exclusions, coverage and hotspots. Missing stages are "not declared", never zero. A1-A3 is a single aggregated module. D is reported separately.
- **What-if:** design alternatives are variants (the optimizer creates copies). There is no separate scenario table.

## Reused

| Need | Reused |
|------|--------|
| Assessment per project and scheme | `certification_assessments` (scheme id `breeam-int-nc-v7.1-mat`; `target_level` holds the target rating as an aspiration) |
| Issue state and declarations | `criterion_assessments` (code `Mat 01`…`Mat 05`) plus row `CONTEXT` for the project BREEAM context |
| Evidence storage, validation, download, review | `assessment_evidence`, `validateEvidenceFile`, owner-only review (`requireOwner`) |
| Audit history | `assessment_history` via `log()`, append-only, with catalog version |
| Request validation | `parseBody` |
| GWP, coverage, hotspots, conversions | existing engine; nothing is recalculated in BREEAM code |
| Building-part tiers | `elementTier` from the EPBD report (`lib/report/model.ts`) |
| XLSX | SheetJS, as in the LEED and EPBD reports |

**No migration.** Every new concept (context, classifications, certificates, zones, milestones) is JSON in the existing `data` column, validated with zod per issue.

## Deliberately not reused

- LEED points, levels, pathways, `scoring.ts` and forecast. BREEAM needs category weights, issue credits, minimum standards and special conditions, none of which are verified. `lib/certification/breeam/evaluate.ts` is a separate evaluator with its own statuses (spec §5.3).
- LEED `routeContext` (it is fixed to the LEED scheme). BREEAM uses `breeamRoute` with the same team scoping.

## Spec entity → implementation

| Spec §11 | Here |
|----------|------|
| CertificationScheme / Issue | `catalog.ts` (`ISSUES`, `SOURCES`) |
| CertificationRuleVersion / RuleProvenance | `RuleProvenance` on every reference value, evidence slot and issue; `BREEAM_CATALOG_VERSION` |
| ProjectCertificationAssessment / IssueAssessment | `certification_assessments` / `criterion_assessments` |
| RequirementEvidence / EvidenceReview | `assessment_evidence` (requirement_id = evidence slot) |
| ProjectBreeamContext | `criterion_assessments` row `CONTEXT` |
| MaterialCategoryMapping / ProductEpdQualification | Mat 02 `classifications` keyed by EPD id |
| MaterialSourcingEvidence | Mat 03 `certificates` + timber evidence slot |
| MaterialEfficiencyMilestone | Mat 05 `phases` |
| AssessmentSnapshot | `evaluated` history entries (status per issue, design variant, catalog version) |
| CertificationAction | derived deterministically per check (`BreeamAction`); not stored |

## Cross-scheme evidence

"Reuse a file from the LEED assessment" copies the stored bytes and SHA-256 into a new evidence row of the BREEAM assessment, with `extracted_values.linkedFrom`. The user does not re-upload. Each assessment keeps its own review state and history. The file is checked to belong to an assessment of the same project.

## Gaps and known limitations

- In the app, one EPD represents one product. "Several products sharing one EPD" cannot be distinguished, and lines that share an EPD count as one product.
- EPD kind (product-specific / manufacturer average / generic) is not in the EPD data. The team classifies it and the app never infers it.
- Timber detection uses keywords (English and Slovenian). It only raises attention and never clears the prerequisite.
- The app calculates GWP only. Other LCA indicators are marked missing.
- No action done/dismissed state for BREEAM actions yet (LEED has `certification_actions`; it could be reused).
- No PDF export (XLSX and JSON only), and no LLM assistant for BREEAM. All checks are deterministic.
- No end-to-end test against a live DB, because migration 0012 is not applied locally.
