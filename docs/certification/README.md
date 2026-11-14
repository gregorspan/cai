# Certification Intelligence (LEED v5 BD+C: New Construction)

Internal certification-readiness and optimization module. It shows which LEED criteria a project's data supports, which prerequisites are open, how far the project is from a target level, and which actions improve readiness. **It never claims official certification.** LEED is a trademark of the U.S. Green Building Council; CarbonArchitect is not affiliated with USGBC or GBCI.

Implementation spec: [ISSUE.md](ISSUE.md) (GitHub issue body). Original brief: [../leed_feature.md](../leed_feature.md). Design decisions: [../DECISIONS.md](../DECISIONS.md) 136–149.

## Run it

```bash
pnpm db:migrate          # applies 0012_certification (5 new tables, additive)
pnpm dev
```

Open a project → **Open certification** → **Start readiness assessment**. The first calculated variant becomes the design variant; pick a desired level and, for MRc2, a baseline variant.

Regenerate the catalog after editing the source JSON (bump `CATALOG_VERSION` in the script):

```bash
pnpm cert:catalog
```

## Architecture

| Layer | File | Notes |
|---|---|---|
| Types | `lib/certification/types.ts` | catalog, project state, results |
| Catalog | `lib/certification/catalogs/` | generated LEED module + registry (BREEAM/DGNB listed as unavailable) |
| Rules | `lib/certification/rules/` | MRp2/MRc2 evaluators on the existing engine's `LineResult`s |
| Evaluation | `lib/certification/evaluate.ts` | pure: catalog + data + state + evidence → status per criterion |
| Scoring | `lib/certification/scoring.ts` | pure: four point states, exclusivity, caps, forecast |
| Recommendations | `lib/certification/recommend.ts` | pure, deterministic actions with in-app links |
| Assembly / what-if | `lib/certification/assessment.ts` | full assessment, scenario impact |
| Persistence | `lib/certification/service.ts` | load/save, append-only history |
| Evidence | `lib/certification/evidence.ts` | upload validation |
| AI | `lib/certification/assistant.ts` | grounded Q&A, PDF value extraction (unverified) |
| Report | `lib/certification/report.ts` | XLSX + PDF |
| API | `app/api/projects/[id]/certification/**`, `app/api/certification/**` | team-scoped |
| UI | `app/(dashboard)/projects/[id]/certification/` | dashboard, scorecard, criterion details |

API: `GET/POST/PATCH /api/projects/:id/certification`, `GET/PATCH …/criteria/:code`, `GET/POST …/evidence`, `GET/PATCH …/evidence/:eid`, `GET/PATCH …/actions`, `POST …/scenario`, `POST …/ask`, `GET …/report?format=xlsx|pdf`, `GET /api/certification/systems`, `GET /api/certification/schemes/:id`.

## Status of the functions

| Status | What |
|---|---|
| **Fully implemented** | Verified LEED v5 BD+C NC catalog (all 16 prerequisites, 33 credits, 110 points, levels, Platinum requirements, MPRs); scoring engine (four separate point states, pathway exclusivity, criterion/category/total caps, prerequisites without points); status rules incl. declarations ≠ verification; target-level forecast with eligibility statements; MRp2 automated assessment from the GWP results; hotspots with EPD references; deterministic action roadmap with action state; evidence upload/validation/review/download; append-only history; scenario impact; readiness report XLSX/PDF; dashboard with filters and criterion details; API with team scoping |
| **Partially implemented** | MRc2: readiness, reduction and indicative pathway band only (never counted; no compliant WBLCA, no industry benchmarks). Scope classification and material categories are heuristics needing expert confirmation. AI evidence extraction: PDF only, values unverified. Option-level points only for credits whose per-threshold tables are not catalogued (MRc3–5, several LT/SS/WE) |
| **Evidence-based only (no automated rule)** | All criteria other than MRp2/MRc2: the app collects documents and declarations and tracks review, but never assesses them automatically |
| **Demonstration-only** | The "Demo / test data" flag marks an assessment as test data; it is shown in the UI and the report |
| **Blocked by missing data or rules** | Substantiated credit points (no verified automated credit rule exists yet); MRc2 EPD-analysis pathways (need CLF or equivalent benchmarks); MPRs (eligibility conditions, listed but not assessed); BREEAM and DGNB (criteria not verified) |
| **Planned** | Reference-guide detail per credit; benchmark import for MRc2 Option 2; IsExternal/LoadBearing from IFC for a precise scope; GBCI/LEED Online import of official results |

## Sources

See [SOURCES.md](SOURCES.md).
