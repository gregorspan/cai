<div align="center">

# 🌿 CarbonArchitect AI

**Embodied carbon you can prove.**

Upload a bill of quantities and an IFC model. Get the CO₂ of every material, compare designs, cut the carbon and share a receipt anyone can check.

[**Open the app →**](https://app.utral.de) &nbsp;·&nbsp; [See it in action](#see-it-in-action) &nbsp;·&nbsp; [Run it locally](#setup) &nbsp;·&nbsp; [Team](#team)

![Next.js 15](https://img.shields.io/badge/Next.js-15-000?logo=nextdotjs) ![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white) ![Postgres](https://img.shields.io/badge/Postgres-Neon-1baf7a?logo=postgresql&logoColor=white) ![Gemini](https://img.shields.io/badge/AI-Gemini-8e75ff?logo=googlegemini&logoColor=white) ![MCP](https://img.shields.io/badge/MCP-server-111827) ![License: MIT](https://img.shields.io/badge/license-MIT-lightgrey)

![CarbonArchitect AI](docs/images/hero.png)

</div>

> **Core rule:** the LLM (Google Gemini) only searches for and matches data. All arithmetic and unit conversion is plain, unit-tested TypeScript (`lib/calc/`), so the same input always gives the same number.

## See it in action

### From files to a decision

<table>
<tr>
<td width="50%"><b>1 · Upload</b><br>Drop the bill of quantities and the IFC model. Every material is matched to a verified EPD.<br><br><img src="docs/demos/upload.gif" alt="Upload files and match EPDs"></td>
<td width="50%"><b>2 · Compare</b><br>Concrete, brick or timber: see which design has the lowest embodied carbon.<br><br><img src="docs/demos/compare.gif" alt="Compare variants"></td>
</tr>
<tr>
<td><b>3 · Cut the carbon</b><br>Lower-carbon swaps for the biggest sources, saved as a new version.<br><br><img src="docs/demos/optimize.gif" alt="Optimize with material swaps"></td>
<td><b>4 · Prove it</b><br>A signed receipt traces every kg to its source. Anyone can verify it, no account needed.<br><br><img src="docs/demos/receipt.gif" alt="Signed carbon receipt"></td>
</tr>
<tr>
<td colspan="2"><b>5 · Ask your AI assistant</b><br>Connect Claude, Cursor or any MCP client with a personal token. It reads your projects, compares variants and answers with your numbers.<br><br><img src="docs/demos/mcp.gif" alt="MCP connector" width="70%"></td>
</tr>
</table>

### Sustainability beyond carbon

<table>
<tr>
<td width="50%"><b>Certification readiness</b><br>Pick the LEED level you aim for and see the points you have and the ones still missing.<br><br><img src="docs/demos/certification.gif" alt="Certification readiness"></td>
<td width="50%"><b>EU Taxonomy</b><br>Pre-check activity 7.1 and do-no-significant-harm, and see what data is still missing.<br><br><img src="docs/demos/taxonomy.gif" alt="EU Taxonomy pre-assessment"></td>
</tr>
<tr>
<td><b>New European Bauhaus</b><br>Rate the design against the NEB Compass and log the decisions behind each rating.<br><br><img src="docs/demos/neb.gif" alt="New European Bauhaus"></td>
<td><b>Level(s)</b><br>Life cycle carbon and the bill of materials come straight from the model. See what is missing for each indicator.<br><br><img src="docs/demos/levels.gif" alt="Level(s) indicators"></td>
</tr>
</table>

Built on the [Next.js SaaS Starter](https://github.com/nextjs/saas-starter), which provides auth, teams, Stripe billing and the dashboard layout.

## What it does

| Feature | What you get | Code |
|---|---|---|
| **Calculation** | kg CO₂e per line item, element type, material and life-cycle stage; total and per m² GFA; top-10 hotspots; excluded lines with reasons | `lib/calc/engine.ts`, `lib/calc/units.ts`, `lib/variants/calc.ts` |
| **EPD forensics** | Every material matched to a real EPD (Quarry MCP or an uploaded EPD PDF): declared unit, stage values, source link, page, validity, match confidence, data-quality flag | `lib/match/`, `lib/quarry/`, `lib/epd/` |
| **Comparison** | Variants of one project side by side, by stage group | `app/api/projects/[id]` |
| **Uncertainty** | Monte Carlo (5,000 seeded runs): median and P5–P95 per variant as error bars, and "X is lower than Y in N % of runs". Ranges by quantity source and EPD data quality, editable in `/dashboard/uncertainty` | `lib/calc/montecarlo.ts`, `lib/calc/uncertainty.ts` |
| **Missing data** | Missing, incomplete or unreliable data (no material, quantity, thickness, density, EPD, GWP factor; duplicates; BOQ vs IFC) ranked high/medium/low by possible GWP effect, with lower–upper ranges from reference data or "unknown"; element vs GWP coverage; verified vs assumed GWP; advice and in-app fixes; warnings when gaps could change the variant ranking | `lib/completeness/` |
| **Optimizer** | "Cut X % CO₂e": material swaps from Quarry, ranked by kg saved, with cost delta when prices are set | `lib/optimize/` |
| **AI assistant** | "Ask" tab on a variant: questions answered from the ledger through tools; every number links to its line item, EPD or variant and is checked in code against the tool results; what-ifs run the optimizer and are applied only on click | `lib/assistant/` |
| **Receipt + verifier** | Canonical-JSON receipt (SHA-256 + HMAC); every kg traces back to line item → IFC element → quantity → conversion → EPD → stage value. The public verifier re-checks it and lists issues | `lib/receipt/` |
| **Carbon passport** | Download a receipt as `<variant>_carbon.ifc`: the uploaded model with `Pset_CarbonArchitect` on every element (GWP A1–A3, A–C, D, EPD, match confidence, receipt sha256, calc version). Geometry is untouched | `lib/passport/` |
| **Whole-life comparison** | Cumulative carbon per year over 20/30/50/60 or custom years: embodied + annual operational energy (entered per variant) + replacements by service life + end of life. Break-even year, savings, contributions, included/excluded modules and an AI explanation of the computed result | `lib/calc/wholelife.ts`, `lib/calc/wholelife-config.ts`, `app/(dashboard)/projects/[id]/whole-life` |
| **Sustainability beyond carbon** | One page with tabs per project: EU Taxonomy 7.1 pre-assessment, all 16 Level(s) indicators, New European Bauhaus values, ISO 6946 U-values and before/after replacements, comfort (EN 16798-1), circularity (ISO 20887), a 2050 roadmap against a user pathway, and an integrated scenario dashboard with trade-offs and an AI investor summary. Missing data stays missing; preliminary, never a certification. See [`docs/sustainability`](docs/sustainability/README.md) | `lib/sustainability/`, `app/(dashboard)/projects/[id]/sustainability` |
| **Certification readiness** | LEED v5 BD+C New Construction readiness per project: complete verified scorecard (16 prerequisites, 33 credits, 110 points), substantiated / potential / declared / official points kept apart, target-level forecast with prerequisite and Platinum checks, MRp2 assessed automatically from the GWP results (scope, categories, top-3 hotspots, strategies), MRc2 baseline-vs-proposed readiness, what-if per variant, evidence upload and review, deterministic action roadmap, grounded AI assistant, XLSX/PDF readiness report. Internal readiness only, never an official LEED decision | `lib/certification/`, `app/(dashboard)/projects/[id]/certification`, `docs/certification/` |
| **Report export** | EPBD-style report per variant (Studio): PDF and XLSX along EN 15978 / Level(s) 1.2 with system boundary, elements by tier, modules A1–A3, A4–A5, B, C and D (separate), per m², per storey, biogenic carbon, P5–P95 range, EPD sources (scheme, number, validity) and the receipt hash | `lib/report/`, `app/api/variants/[id]/report` |

### Calculation rules

```
kg_co2e(stage) = quantity_in_declared_unit × gwp_total(stage) / declared_unit_amount
```

- Unit conversion: same unit → 1; m3 → kg × density; m3 → t × density / 1000; m2 → m3 × thickness; m2 → kg × thickness × density; kg ↔ t. Anything else, or a missing density or thickness, gives no result. The line becomes `needs_review` with a note saying what is missing.
- Stage groups: **A1–A3** product, **A4–A5** construction, **B1–B7** use, **C1–C4** end of life. **D** is always shown separately and never added to the total.
- A stage the EPD does not declare is "not declared", not zero.
- **Biogenic carbon toggle** (global, display only): on = GWP-total; off = GWP-fossil + GWP-luluc for lines whose EPD declares the split. Lines without a usable split are labelled "biogenic data not available" and use GWP-total either way. With biogenic carbon included, the A1–A3 uptake and its C3/C4 release are shown as separate bars. Stored results and receipts are always GWP-total. See [`docs/DECISIONS.md`](docs/DECISIONS.md) 68–72.
- **3D heatmap** (variant page, "3D" tab): each counted line's kg CO₂e is split over its IFC elements by volume (area, then count) in `lib/heatmap/attribution.ts`; colours are quantile bins (`lib/heatmap/scale.ts`), grey for elements with no counted line. Toggles: total / per m³, A1–A3 / A–C, biogenic on/off. Click an element to change its material (whole build-up from another variant, or another EPD per line; saved as a custom variant, imported variants stay unchanged, `lib/mix/`); its ledger entry opens below the model. See [`docs/DECISIONS.md`](docs/DECISIONS.md) 73–78 and 159–161.
- **Layers:** a line with confirmed layers (from an IFC layer set, or an Excel build-up row split by `split_layers` and confirmed by the user) is matched and calculated per layer; its total is the sum of its layers. Layer quantities are computed in `lib/layers/layers.ts`, never by the LLM. See [`docs/DECISIONS.md`](docs/DECISIONS.md) 41–46.
- Full precision is stored; numbers are only rounded in the UI. `CALC_VERSION = "1.1.0"`.
- Plausibility guard: a line whose A1–A3 works out above 25 kg CO₂e per kg of material is excluded as `needs_review` (this catches wrong declared units in source data). EPDs declared per kg/t above that limit are flagged `gwp_implausible` and not offered as match candidates.

### Match status

Gemini generates 1–3 search queries (German + English, because ÖKOBAUDAT is German), Quarry returns up to 15 candidates, and Gemini picks one with a forced function call (`mode: ANY`). The result is validated with zod.

| Confidence | Status |
|---|---|
| ≥ 0.7 | `auto` |
| 0.4–0.7 | `needs_review` |
| < 0.4 or no candidate | `no_match` (excluded from totals, listed visibly) |

The user can confirm, reject or pick another EPD on every line. Each change triggers a recalculation. Identical material texts are matched once (`match_cache`).

## Tech stack

Next.js 15 (App Router) · React 19 · TypeScript · PostgreSQL + Drizzle ORM · Stripe · Tailwind 4 + shadcn/ui · Recharts · Google Gen AI SDK (Gemini) · MCP SDK (Quarry) · SheetJS (`xlsx`) · `@react-pdf/renderer` · `web-ifc` · zod · vitest · pnpm.

Details: [`docs/STACK.md`](docs/STACK.md).

## Repository layout

```
app/api/
  projects/                 projects CRUD, variant upload (xlsx + ifc)
  variants/[id]/            variant detail, match-batch, optimize, apply-swaps, receipt, assistant, report (PDF/XLSX)
  line-items/[id]/match     confirm / reject / change EPD
  epds/upload-pdf           EPD PDF → Gemini extraction
  quarry/search             EPD search box (Quarry proxy)
  prices                    material prices (optimizer cost delta)
  receipts/[id]/            receipt JSON, verification checkout, PDF report, carbon-ifc (passport)
  verify                    public receipt verifier (no login)
  stripe/webhook            starter webhook + Verification payment
lib/
  calc/       pure calculation engine + unit conversion
  import/     BOQ parser (xlsx), IFC parser (web-ifc), LLM column-mapping fallback
  quarry/     MCP client (20 s timeout, 2 retries, SSE fallback) + response normalizer
  layers/     layer rows: IFC layer sets, Excel build-up split (split_layers), layer quantities
  match/      per-line and per-layer AI matching + batched runner
  epd/        EPD storage, PDF extraction, soda4LCA client + ILCD normalizer
  optimize/   swap search + greedy selection
  assistant/  ledger tools (team-scoped, read-only), Gemini tool loop, number/citation check
  receipt/    canonical JSON, HMAC, receipt builder, verifier, PDF report
  passport/   carbon passport: per-element GWP from a receipt, written into the IFC (Pset_CarbonArchitect)
  report/     EPBD-style report model, PDF + XLSX renderers, national limit-value extension point
  entitlements.ts   Free vs Studio limits (single source of truth)
  env.ts            environment validation
data/
  hackathon/        input files: 3 IFC models + 3 bills of quantities
  fixtures/quarry/  real Quarry responses used by the tests
docs/
  STACK.md, INPUT_FORMATS.md, QUARRY_TOOLS.md, DECISIONS.md
tests/              vitest unit tests + golden snapshot
scripts/            seed-demo.ts, stripe-setup.ts, inspect-boq.ts, quarry-probe.mts
```

## Input files

The demo uses the hackathon building **Stavba M** in three variants: `A_beton` (concrete), `B_opeka` (brick) and `C_les` (timber), stored in `data/hackathon/`.

- **Bills of quantities** (`popis_Stavba_M_*.xlsx`): sheet `Elementi`, one row per element layer, with columns `GlobalId | IfcClass | Oznaka | Ime | Etaza | Sloj | Material | Kategorija | Debelina_m | Povrsina_m2 | Prostornina_m3 | Gostota_kg_m3 | Masa_kg`. Quantity = volume (m3), otherwise area (m2), otherwise mass (kg). Unknown layouts fall back to an LLM column mapping.
- **IFC models** (`Stavba_M_*.ifc`): IFC4, with base quantities for every element. Elements are linked to line items by the exact **GlobalId**; material-name similarity is only the fallback. If IFC parsing fails, the variant still works from the bill of quantities alone.
- **GFA is not in the files.** Per-m² values appear once a user enters `gfa_m2` on the project.

Full analysis: [`docs/INPUT_FORMATS.md`](docs/INPUT_FORMATS.md).

## Setup

### Prerequisites

- Node.js 20+ and pnpm 10
- PostgreSQL (local or Docker; `pnpm db:setup` can start one for you)
- [Stripe CLI](https://docs.stripe.com/stripe-cli), logged in with `stripe login`
- A Google Gemini API key and access to a Quarry MCP server

### 1. Install and create `.env`

```bash
pnpm install
pnpm db:setup          # interactive: creates .env with Postgres, Stripe and auth values
```

Then add the CarbonArchitect variables to `.env`:

| Variable | Required | Purpose |
|---|---|---|
| `POSTGRES_URL` | yes | Postgres connection string |
| `AUTH_SECRET` | yes | JWT session secret (`openssl rand -base64 32`) |
| `BASE_URL` | yes | e.g. `http://localhost:3000` |
| `STRIPE_SECRET_KEY` | yes | test-mode key, `sk_test_…` |
| `STRIPE_WEBHOOK_SECRET` | yes | `whsec_…` printed by `stripe listen` |
| `GEMINI_API_KEY` | yes | Gemini: matching, column mapping, PDF extraction, optimizer queries |
| `GEMINI_MODEL` | no | defaults to `gemini-3.8-flash`; on the free tier use `gemini-3.5-flash-lite` (larger daily quota) |
| `GEMINI_RPM` | no | requests per minute per server process (free tier: 5–10); `0` = no limit. 429s are retried after the server's suggested delay; daily-quota errors fail fast |
| `QUARRY_MCP_URL` | yes | Quarry MCP endpoint (hackathon: `https://quarry.ex.priot.si/mcp`) |
| `QUARRY_MCP_TOKEN` | no | Bearer token, if your Quarry server needs one |
| `SODA4LCA_BASE_URL` | no | soda4LCA node for the EPD fallback after Quarry, e.g. `https://oekobaudat.de/OEKOBAU.DAT/resource` or `https://data.environdec.com/resource`. Unset = no soda4LCA step |
| `RECEIPT_HMAC_SECRET` | yes | ≥ 32 characters; signs receipts (`openssl rand -hex 32`) |
| `STRIPE_PRICE_STUDIO_MONTHLY` | yes | Studio subscription price id, `price_…` |
| `STRIPE_PRICE_VERIFICATION` | yes | one-time Verification price id, `price_…` |

All variables are validated at server startup (`lib/env.ts`, called from `instrumentation.ts`). A missing or invalid value stops the server with a list of what is wrong. For local debugging you can set `SKIP_ENV_VALIDATION=1`; features that need a missing variable then fail when they are used.

### 2. Create the Stripe prices (test mode)

```bash
pnpm stripe:setup
```

The script is idempotent (it uses price lookup keys) and only runs with an `sk_test_` key. It creates **Studio** (€49 / month, 14-day trial) and **Receipt verification** (€19 one-time), and prints the two `STRIPE_PRICE_*` lines to paste into `.env`.

### 3. Database

```bash
pnpm db:migrate        # starter tables + CarbonArchitect tables (migration 0001_carbon_architect)
pnpm db:seed           # starter user test@test.com / admin123 and team
pnpm seed:demo         # demo user, project "Stavba M" with all three variants, EPD matching
```

`pnpm seed:demo` is idempotent: re-run it to resume matching. It creates `demo@carbonarchitect.local` / `demo1234`, imports the three variants from `data/hackathon/` and matches every material once against live Quarry. All fetched EPDs are stored in Postgres, so the demo also works when Quarry is offline. It also fills the whole-life, certification (LEED v5, BREEAM) and sustainability pages with labelled demo inputs (`scripts/demo-extras.ts`), but only where nothing has been entered yet. Options: `--gfa <m²>` sets the gross floor area, `--studio` puts the demo team on Studio without Stripe (local demos only). Exit code 3 means `GEMINI_API_KEY` is missing and matching was skipped.

### 4. Run

```bash
pnpm dev
```

Open http://localhost:3000 and sign in as `demo@carbonarchitect.local` / `demo1234` (or `test@test.com` / `admin123`).

### 5. Stripe webhooks (local)

In a second terminal:

```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook
```

Copy the printed `whsec_…` into `STRIPE_WEBHOOK_SECRET` and restart `pnpm dev`. The webhook handles:

- `customer.subscription.updated` / `.deleted` → the team's plan (Free / Studio)
- `checkout.session.completed` with `metadata.receipt_id` → `receipts.verify_paid = true`

Test card: `4242 4242 4242 4242`, any future expiry date, any CVC.

## Quarry MCP connection

Quarry is a read-only MCP server with construction products and EPDs (ÖKOBAUDAT and others). The client in `lib/quarry/client.ts`:

- connects over **Streamable HTTP** and falls back to **SSE** if the server only supports SSE
- sends `Authorization: Bearer $QUARRY_MCP_TOKEN` when the token is set
- keeps one connection per server process, with a 20 s timeout per call and 2 retries
- wraps `search_products`, `get_product`, `search_documents` and `list_reference`

Check the connection and list the tools:

```bash
QUARRY_MCP_URL=... QUARRY_MCP_TOKEN=... npx tsx scripts/quarry-probe.mts tools
```

All tools and their input schemas: [`docs/QUARRY_TOOLS.md`](docs/QUARRY_TOOLS.md). Real responses used by the normalizer tests: `data/fixtures/quarry/`.

**Offline behaviour:** EPD sources are tried in the order **Quarry → soda4LCA → local cache**. If Quarry is unreachable or finds nothing, and `SODA4LCA_BASE_URL` is set, the app searches that soda4LCA node (`lib/epd/soda4lca.ts`). If Quarry is unreachable and soda4LCA gives nothing, it uses the EPDs already cached in the `epds` table and shows a "Quarry offline, using cached data" banner. The materials table and the "Change EPD" search show each EPD's source (Quarry, soda4LCA, PDF, cached). GWP values are never invented. A line without an EPD stays `no_match`, is excluded from totals and is listed visibly.

## soda4LCA fallback

`lib/epd/soda4lca.ts` uses the public soda4LCA REST API (`GET /processes?search=true&name=…&format=json`, `GET /processes/{uuid}?version=…&format=json`, `GET /flows/{uuid}?format=json`). It sends no auth and only an `Accept` header, with a 20 s timeout, 1 retry and a 1 h in-process cache. `lib/epd/soda4lca-normalize.ts` maps the ILCD + EPD-extension dataset to the same `epds` + `epd_stage_values` shape as Quarry, with `source = 'soda4lca'` and `external_id = <uuid>:<version>`.

```bash
SODA4LCA_BASE_URL=https://data.environdec.com/resource npx tsx scripts/soda4lca-probe.mts search "ready-mix concrete"
SODA4LCA_BASE_URL=... npx tsx scripts/soda4lca-probe.mts process <uuid> <version> data/fixtures/soda4lca/process_<uuid>.json
```

Real responses used by the normalizer tests: `data/fixtures/soda4lca/`. The probe replaces person contacts (data generator, verifier) with `[redacted contact]` before writing.

## EPD knowledge base

Fetched EPDs are kept as a project-independent knowledge base keyed by registry (`epds.source`) and registry id (`external_id`). Each EPD records its source URL, when it was retrieved (`fetched_at`) and last checked (`checked_at`), its validity, a content hash and the raw registry payload. Fetching the same content again changes nothing; changed content adds a new row to `epd_versions` and keeps the old one. Results record which dataset version they used (`results.epd_version` = `epd_versions.retrieved_at`). Rules: `lib/epd/knowledge-base.ts`.

```bash
pnpm epd:refresh                   # re-fetch every cached Quarry / soda4LCA EPD and compare hashes
pnpm epd:refresh --source quarry   # one registry; also --id <epd id> (repeatable) and --dry-run
```

The refresh prints one line per EPD (`unchanged`, `new_version`, `replaced`, `unavailable`, `error`, `skipped`) and marks expired EPDs. The **EPD library** page (`/epds`) lists the cached EPDs with their registry, scheme, standard, validity and version history.

## Plans (Stripe test mode)

| Plan | Limits |
|---|---|
| **Free** | 1 project, 3 variants, A1–A3 only, no optimizer, receipt marked "unsigned – free plan" (no HMAC) |
| **Studio** | unlimited projects, all stages, optimizer, signed receipts |
| **Verification** (one-time) | unlocks the downloadable PDF report for one receipt. The on-screen report is always free |

Limits live in one place, `getEntitlements(teamId)` in `lib/entitlements.ts`. API routes enforce them (HTTP 402), and the UI uses the same function to show locked states with an upgrade button.

## Receipt and verifier

`POST /api/variants/:id/receipt` builds a `carbonproof.receipt/1` payload. The payload is serialized as canonical JSON (keys sorted recursively, no whitespace) and stored with:

- `sha256` of the canonical JSON
- `hmac = HMAC-SHA256(RECEIPT_HMAC_SECRET, canonical)` (Studio only)

The public verifier (`/verify`, `POST /api/verify`) accepts a receipt JSON file and, optionally, the original bill of quantities. It reports pass or fail, with a reason, for each check:

1. The HMAC matches (issued by us, unchanged).
2. Every line's `kg_co2e` recomputes exactly from quantity × factor × stage value.
3. Totals equal the sum of the lines; D is not in the total.
4. EPD stage values still match the `epds` cache (and Quarry live, if reachable); expired `valid_until` is flagged.
5. Stage coverage: lines missing A1–A3 are flagged; undeclared A4–C4 stages are reported.
6. If a bill of quantities is uploaded, quantities match row by row.

Result: **Verified** or **Issues found (n)**.

## Tests

```bash
pnpm test              # all tests
pnpm typecheck
pnpm lint
pnpm build
```

| Test file | Covers |
|---|---|
| `tests/units.test.ts` | every unit conversion, missing density / thickness |
| `tests/engine.test.ts` | stage calculation, D excluded from total, undeclared stages, rounding, plausibility guard |
| `tests/boq.test.ts` | BOQ parser on all 3 real files (rows > 0, no NaN, units normalized) |
| `tests/quarry-normalize.test.ts` | Quarry normalizer on the real fixtures |
| `tests/receipt.test.ts` | canonical JSON, SHA-256/HMAC, verifier tamper test (one changed EPD value + one deleted stage → both reported) |
| `tests/optimize.test.ts` | greedy swap selection |
| `tests/golden.test.ts` | golden snapshot of one real variant's totals |
| `tests/assistant.test.ts` | assistant tools on fakes, team scoping, number/citation check, what-if never writes, tool loop (LLM mocked) |
| `tests/layers.test.ts` | Excel build-up row → layer quantities (LLM mocked), layered IFC wall → area × thickness, per-layer engine totals, per-layer receipt lines |
| `tests/wholelife.test.ts` | cumulative sums, replacement years and amounts, service-life categories, operational energy with missing factors, crossover year, no-crossover and multiple-crossing cases, LLM number guard |
| `tests/completeness.test.ts` | missing-data detection (density, thickness, EPD, quantity, units, layers, IFC elements, duplicates), reference ranges, priority rules (unknown impact is never low), completeness summary (element vs GWP coverage), cross-variant warnings, LLM number guard |

## Demo script (5 steps)

1. **Upload:** create project "Stavba M" (building type, GFA), add variant `A_beton` with `popis_Stavba_M_A_beton.xlsx` + `Stavba_M_A_beton.ifc`. Matching runs in batches of 5 with a progress bar.
2. **Results:** open the variant. Overview shows the total, kg CO₂e/m², the stage-group chart and the top-10 hotspots. Materials shows each line's EPD, confidence and conversion; hover a number to see quantity × factor × value ← EPD, stage, source and page.
3. **Compare:** add `B_opeka` and `C_les`. The project page compares concrete vs brick vs timber by stage group, with total, per m², hotspot count and coverage %.
4. **Optimize:** on the concrete variant, set the target (e.g. 20 %), review the proposed swaps and kg saved, then click "Create optimized variant".
5. **Verify:** generate and download the receipt and open `/verify`. The unchanged receipt shows **Verified**. Edit one EPD value and delete one stage in the JSON, upload it again: **Issues found**. Both edits are named in the EPD check, along with the broken signature, the recomputed line and the totals.

## Contributing

All changes go through a pull request. CI (`.github/workflows/ci.yml`) runs `pnpm install --frozen-lockfile`, `typecheck`, `lint`, `test` and `build` on every PR.

- **Branch names:** `feat/<issue>-<short-name>` for features, `chore/<issue>-<short-name>` for tooling, docs and cleanup.
- **One issue per PR.** Put `Closes #N` in the PR description (the template asks for it).
- **Rebase on `main`** before opening the PR. PRs are **squash merged**.
- **Schema first:** any change to `lib/db/schema.ts` (plus its migration) goes in its own PR and merges before the features that use it, because almost every feature touches the schema.
- `main` should be protected (require a PR and a passing `Build and test` check). This needs repo admin rights.

## Decisions

Where the spec could not be followed literally (input format, Gemini instead of Claude, Quarry data quirks, plan rules), the choice is recorded in [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Out of scope (later)

B-stage scenarios, national limit-value checks, supplier price feeds, multi-language UI.

## Team

Team **CAI**, built for the AI Hackathon:

- **Gregor Špan** · [@gregorspan](https://github.com/gregorspan)
- **Tanej Buhin** · [@Tanejb](https://github.com/Tanejb)

## License

MIT, see [LICENSE](LICENSE) (inherited from the Next.js SaaS Starter).
