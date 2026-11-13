Closes #

## What changed

<!-- One issue per PR. Short summary of the change and why. -->

## How it was tested

<!-- Commands you ran, manual steps, screenshots for UI changes. -->

## Checklist

- [ ] No secrets, API keys or `.env` values in the diff
- [ ] `pnpm build` passes
- [ ] `pnpm test`, `pnpm typecheck` and `pnpm lint` pass
- [ ] Rebased on `main` before opening this PR
- [ ] Touches `lib/db/schema.ts`: **yes / no**
  - If yes: this PR contains only the schema change and its migration, and merges before any feature that depends on it.
