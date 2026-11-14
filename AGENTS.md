# AGENTS.md

Notes for AI coding agents (and humans) working in this repo.

## Production

- Hosted on Vercel, project `cai`: https://app.utral.de (also https://cai-black.vercel.app). DNS for `utral.de` is in Cloudflare (`app` CNAME → `cname.vercel-dns.com`, proxy off). Pushing to `main` deploys to production.
- Database: Neon Postgres (Vercel Marketplace, region `fra1`). `POSTGRES_URL` and related variables are injected by the integration.

## Database migrations

**Migrations do not run on deploy.** When a PR adds a migration in `lib/db/migrations/`, apply it to the production database before or right after the PR is merged. If you don't, the deployed code will query tables or columns that don't exist yet.

```bash
# 1. Pull production env to a temp file outside the repo
T=$(mktemp -d)
vercel env pull "$T/prod.env" --environment production --yes

# 2. Migrate using the direct (unpooled) connection
POSTGRES_URL="$(grep '^POSTGRES_URL_NON_POOLING=' "$T/prod.env" | cut -d= -f2- | tr -d '"')" pnpm db:migrate

# 3. Delete the production secrets
rm -rf "$T"
```

- Prefer additive, backwards-compatible migrations (new tables or nullable columns) so the order of "migrate" and "deploy" doesn't matter.
- **Never run `pnpm db:seed` against production.** It creates a `test@test.com` / `admin123` account and duplicate Stripe products.
