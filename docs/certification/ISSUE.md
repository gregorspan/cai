# Certification Intelligence: LEED v5 BD+C readiness and optimization

> Full instruction: `docs/leed_feature.md`. This issue is the implementation specification derived from it after inspecting the repository.

## Overview

A new module that tells a project team, for **LEED v5 BD+C: New Construction**, which criteria apply, what the project data already supports, which prerequisites are open, how many points are potentially available, what evidence is missing, and **which concrete actions** would improve readiness — including actions that can be done inside CarbonArchitect (EPD matching, missing data, optimizer, variant comparison).

It is an **internal readiness assessment**. It never claims official certification and never awards points from missing data, declarations or LLM output.

## Business objective

Turn certification criteria into project decisions: Project data → requirements → evidence → points → improvement actions → scenario optimization → reassessment. The embodied-carbon criteria (MRp2, MRc2) reuse the existing calculation engine, which is the part no checklist tool has.

## Repository findings (Phase 1)

| Area | Finding |
|---|---|
| Stack | Next.js 15 App Router, React 19, TypeScript strict, Drizzle + Postgres, Tailwind 4 + shadcn-style UI, Recharts, vitest, ESLint; pnpm |
| Auth / scoping | JWT cookie; one team per user; `requireTeam` / `requireProject` / `requireVariant` in `lib/auth/team.ts`; route handlers wrapped in `handle()` |
| Plans | `lib/entitlements.ts` (Free: A1–A3 only; Studio: all stages, optimizer, report export) |
| Project model | `projects` → `variants` (design scenarios) → `model_versions` → `line_items` / `layers` / `ifc_elements`; results append-only in `results` |
| GWP | `lib/calc/engine.ts` (pure), loaded via `computeForVariant` (`lib/variants/calc.ts`); hotspots, coverage, per-stage values, EPD quality flags |
| EPD provenance | `epds`, `epd_versions`, quality flags (`lib/epd/quality.ts`) |
| Scenarios ("What-if") | Optimizer creates an optimized **copy variant** (`/api/variants/[id]/apply-swaps`); variants of a project are the scenarios |
| Missing data | `lib/completeness` (pure detection + LLM explanation with number check) |
| LLM | Google Gemini via `lib/ai/llm.ts` (forced tool calls; LLM never produces numbers used in calculations) |
| Tests | vitest, 383 tests green before this work |

What-if Studio and Carbon Budget Planner from the brief map to the existing optimizer + variant comparison; no separate services exist, so the module integrates with variants as scenarios.

## Functional requirements

1. Scheme selection: LEED v5 BD+C NC available; BREEAM and DGNB listed as **not available** (no fictitious rules).
2. Complete verified scorecard: 16 prerequisites, 33 credits, 110 points, 8 categories, levels 40/50/60/80, Platinum requirements, 3 MPRs. Every entry has a source and verification date.
3. Four point states kept separate: internally substantiated, potential, user-declared, officially awarded.
4. Scoring: official maxima, pathway exclusivity, no double counting, criterion and category caps, prerequisites without points, missing data ≠ compliance.
5. Statuses: NOT_ASSESSED, MISSING_DATA, EVIDENCE_SUBMITTED, AUTO_CHECK_PASSED, NOT_MET, NEEDS_EXPERT_REVIEW, NOT_APPLICABLE, OFFICIALLY_CONFIRMED.
6. Forecast to a target level, with unresolved prerequisites and level-specific requirements; explicit statement when points alone do not establish eligibility.
7. MRp2 automated assessment from existing GWP results: quantities, A1–A3 coverage, unit compatibility, required material categories, scope (with user confirmation for hardscape/ancillary), top-three hotspots with EPD references, documented strategies.
8. MRc2 readiness: baseline vs proposed variant on the same scope, reduction %, indicative whole-building-LCA band (never counted), Platinum 20 % check, comparability warnings, required LCA/EPD evidence.
9. Scenario impact: assessing another variant shows which criteria change and the GWP delta; unrelated criteria stay unchanged; original scenario preserved.
10. Actionable roadmap per criterion: deterministic actions (type, explanation, inputs, benefit, points impact, evidence, review need, in-app link, source).
11. Evidence management: upload (validated type/size/signature, sha256, original kept), structured declarations, review status, reviewer; AI-extracted values stored as unverified.
12. Contextual AI assistant answering from the computed assessment only; numbers and criterion codes checked in code.
13. Readiness report export (XLSX, PDF) with disclaimer.
14. Append-only assessment history.

## Technical architecture

```
lib/certification/
  types.ts                 catalog + state + result types
  catalogs/                versioned catalogs (generated LEED module), registry incl. unavailable systems
  rules/                   embodied-carbon evaluators (MRp2, MRc2) + requirement definitions
  evaluate.ts              evaluation engine (pure): catalog + project data + state + evidence → results
  scoring.ts               scoring engine (pure): point states, exclusivity, caps, forecast
  recommend.ts             recommendation engine (pure, deterministic)
  assessment.ts            assembly + scenario impact
  service.ts               DB loading/saving, history
  evidence.ts              upload validation
  assistant.ts             LLM explanation with number/code grounding
  report.ts                report model + XLSX/PDF
```

Certification data (catalog) is separate from assessment logic; no criterion is a frontend conditional.

## Data model (migration 0012, additive)

`certification_assessments` (project × scheme, target level, design/baseline variant, catalog version, demo flag), `criterion_assessments` (declarations, pathways, N/A, official result, structured data), `assessment_evidence` (file + hash + extracted values + review), `certification_actions` (state of generated actions), `assessment_history` (append-only). The catalog itself is versioned code, not tables (reviewed in PRs, tested; assessments store the catalog version).

## API

`GET /api/certification/systems` · `GET /api/certification/schemes/[id]` (scorecard) · `POST|GET /api/projects/[id]/certification` (create/get assessment incl. points, prerequisites, actions) · `PATCH /api/projects/[id]/certification` (target, scenarios) · `GET|PATCH /api/projects/[id]/certification/criteria/[code]` (detail, declarations, structured data) · `POST /api/projects/[id]/certification/evidence` · `PATCH /api/projects/[id]/certification/evidence/[eid]` (review) · `PATCH /api/projects/[id]/certification/actions` · `POST /api/projects/[id]/certification/scenario` (what-if impact) · `POST /api/projects/[id]/certification/ask` (assistant) · `GET /api/projects/[id]/certification/report?format=xlsx|pdf`.

## Frontend

`/projects/[id]/certification`: overview (points by state, target level, prerequisites, completeness), visual scorecard by category with filters, expandable criterion details (explanation, source, requirements, evidence, automated results, missing data, actions, point calculation, history), missing-evidence view, MRp2 hotspots, MRc2 scenarios, assistant, report links. Link from the project page.

## Source dependencies

LEED v5 BD+C Rating System (July 2026 edition) and official NC scorecard XLSX; LEED MPR page. See `docs/certification/SOURCES.md`.

## Acceptance criteria

See §20 of `docs/leed_feature.md`; all items covered by the implementation and the test scenarios A–H.

## Test plan

Unit tests (`tests/certification*.test.ts`): catalog integrity (110 points, category maxima, prerequisites without points, unique codes), scoring (exclusivity, caps, forecast), scenarios A–H, evidence validation, assistant grounding, report model, route scoping. Full suite, typecheck, lint, build in CI.

## Known limitations

- Only MRp2 has an automated assessment; MRc2 is semi-automated and never substantiates points (no compliant WBLCA, no industry benchmarks in the app). All other criteria are evidence-based.
- Per-threshold point tables of several credits are not catalogued (option maxima only).
- Scope classification uses IFC classes and material-name keywords; expert confirmation required.
- Certification level ranges come from the general USGBC LEED page.
