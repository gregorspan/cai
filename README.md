# CarbonArchitect AI (team CAI)

Upload a building variant (bill of quantities + IFC model) and get embodied carbon (GWP, kg CO₂e) per line item, element type, life-cycle stage, total and per m². Every material is matched to a real EPD from [Quarry](data/HACKATHON.md) or an uploaded EPD PDF. Variants can be compared, an optimizer proposes lower-carbon swaps, and every result comes with a **carbon receipt** that anyone can verify at `/verify`.

**Core rule:** the LLM (Google Gemini) only searches for and matches data. All arithmetic and unit conversion is plain, unit-tested TypeScript (`lib/calc`), so the same input always gives the same number.

Built on the Next.js SaaS starter (auth, teams, Stripe billing, Drizzle/Postgres). See [`docs/STACK.md`](docs/STACK.md), [`docs/INPUT_FORMATS.md`](docs/INPUT_FORMATS.md), [`docs/QUARRY_TOOLS.md`](docs/QUARRY_TOOLS.md) and [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Setup

```bash
pnpm install
cp .env.example .env            # then fill it in (see below)
docker run -d --name cai-postgres -e POSTGRES_USER=cai -e POSTGRES_PASSWORD=cai -e POSTGRES_DB=cai -p 54330:5432 postgres:16
pnpm db:migrate
pnpm seed:demo                  # demo user, project "Stavba M", 3 variants, EPD matching
pnpm dev                        # http://localhost:3000
```

Checks: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`.

## Environment variables

| Variable | Purpose |
|---|---|
| `POSTGRES_URL` | Postgres connection string |
| `AUTH_SECRET` | session JWT secret (`openssl rand -hex 32`) |
| `BASE_URL` | public URL, used in Stripe redirects |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe **test mode** keys |
| `STRIPE_PRICE_STUDIO_MONTHLY`, `STRIPE_PRICE_VERIFICATION` | printed by `pnpm stripe:setup` |
| `GEMINI_API_KEY` | Google Gemini: matching, PDF extraction, optimizer |
| `GEMINI_MODEL` | optional, default `gemini-3.8-flash` |
| `QUARRY_MCP_URL`, `QUARRY_MCP_TOKEN` | Quarry MCP endpoint and bearer token |
| `RECEIPT_HMAC_SECRET` | ≥ 32 chars, signs receipts (`openssl rand -hex 48`) |

All are validated at server start (`instrumentation.ts` → `lib/env.ts`) and the server refuses to start with a list of what is missing. For local work without some keys: `SKIP_ENV_VALIDATION=1 pnpm dev` (features that need a missing key fail with a clear message).

## Quarry connection

The app is an MCP client (`lib/quarry/client.ts`): Streamable HTTP with SSE fallback, 20 s per call, 2 retries, `get_product` cached in-process for an hour. Set `QUARRY_MCP_URL=https://quarry.ex.priot.si/mcp` and `QUARRY_MCP_TOKEN` to the hackathon key from `data/HACKATHON.md`. Tool names and schemas are in `docs/QUARRY_TOOLS.md`; `npx tsx scripts/quarry-probe.mts tools` lists them live.

If Quarry is unreachable, matching and EPD search use EPDs already stored in the DB and the UI shows "Quarry offline, using cached data". GWP values are never invented: a line without an EPD stays `no_match`, is excluded from totals and is listed with the reason.

## Demo seed

```bash
pnpm seed:demo                  # idempotent; re-run to resume matching
pnpm seed:demo --gfa 320        # set gross floor area (not in the hackathon files)
pnpm seed:demo --studio         # local demo only: put the demo team on Studio without Stripe
```

Creates `demo@carbonarchitect.local` / `demo1234`, team "CarbonArchitect Demo", project "Stavba M" with variants A – beton, B – opeka, C – les from `data/hackathon/`, and matches every material once against live Quarry (needs `GEMINI_API_KEY`). All fetched EPDs are stored in Postgres, so the demo works offline afterwards. Exit code 3 means the variants were imported but matching was skipped because the key is missing.

## Stripe (test mode only)

```bash
pnpm stripe:setup               # creates/finds the Studio (monthly) and Verification (one-time) prices → paste into .env
stripe login
stripe listen --forward-to localhost:3000/api/stripe/webhook   # prints whsec_… → STRIPE_WEBHOOK_SECRET
```

- **Free:** 1 project, 3 variants, A1–A3 only, no optimizer, receipts marked "unsigned – free plan".
- **Studio** (`STRIPE_PRICE_STUDIO_MONTHLY`): unlimited projects, all stages, optimizer, signed receipts. `/pricing` → starter checkout.
- **Verification** (`STRIPE_PRICE_VERIFICATION`): one-time Checkout (`mode: payment`, `metadata.receipt_id`) from `/verify`; the webhook sets `receipts.verify_paid = true` on `checkout.session.completed`, which unlocks the PDF report. Test card `4242 4242 4242 4242`.

Limits are enforced in one place, `getEntitlements(teamId)` (`lib/entitlements.ts`), and used by both API routes and UI.

## Demo script (5 steps)

1. **Upload:** sign in as the demo user → Projects → "Stavba M" (or create a project and upload `data/hackathon/popis_Stavba_M_A_beton.xlsx` + `Stavba_M_A_beton.ifc` under *Add variant*). The progress bar matches 5 materials per request until the variant is `ready`.
2. **Results:** open *A – beton* → *Overview* (totals, per m², stage chart, top 10 hotspots, excluded lines). Hover any kg value to see `quantity × factor × value ← EPD, stage, source, page`. *Materials* shows each match with EPD link, validity, quality flags and confidence; confirm, reject, change EPD (Quarry search) or upload an EPD PDF. *IFC elements* shows GlobalId → linked line.
3. **Compare:** back on the project page, concrete vs brick vs timber side by side by stage group, with total, per m², hotspot count and coverage.
4. **Optimize:** *Optimize* tab → slide to 20 % → *Find swaps* → tick swaps → *Create optimized variant* ("A – beton – optimized"). Add prices under *Prices* to see cost deltas.
5. **Verify a tampered receipt:** *Receipt* → *Generate* → *Download JSON*. On `/verify` upload it → **Verified**. Edit one `gwp_per_declared_unit` and delete one entry from a line's `stages`, upload again → **Issues found**: the changed EPD value and the missing stage are both listed (plus the broken HMAC, recomputation and totals).

## Layout

| Path | What |
|---|---|
| `lib/calc/` | `units.ts` (conversion), `engine.ts` (pure calculation, `CALC_VERSION`) |
| `lib/import/` | `boq.ts` (SheetJS), `ifc.ts` (web-ifc), `llmMapper.ts` (unknown layouts) |
| `lib/quarry/` | MCP client, `normalize.ts` (Quarry product → EPD + stage values) |
| `lib/match/` | Gemini matching (`make_queries`, `choose_epd`), batch runner |
| `lib/optimize/` | greedy swap selection (pure) + Quarry/Gemini alternative search |
| `lib/receipt/` | canonical JSON + HMAC, receipt builder, verifier, PDF report |
| `app/(dashboard)/projects` | projects, variant tabs; `/verify`, `/settings/prices`, `/pricing` |
| `tests/` | units, engine, golden variant, BOQ parser (3 real files), Quarry normalizer (real fixtures), receipt + tamper |
