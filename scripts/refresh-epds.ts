/**
 * Refreshes the EPD knowledge base (#20): re-fetches cached Quarry / soda4LCA EPDs, compares the
 * content hash and appends a new dataset version when it changed. Unchanged EPDs keep their data
 * and version; only `checked_at` moves. Expired EPDs are listed.
 *
 *   pnpm epd:refresh                    # all refreshable EPDs
 *   pnpm epd:refresh --source quarry    # one registry (quarry | soda4lca)
 *   pnpm epd:refresh --id 12 --id 40    # selected EPDs
 *   pnpm epd:refresh --dry-run          # compare only, write nothing
 */
import 'dotenv/config';
import { client } from '@/lib/db/drizzle';
import type { EpdSource } from '@/lib/db/schema';
import { closeQuarry } from '@/lib/quarry/client';
import { REFRESHABLE_SOURCES } from '@/lib/epd/knowledge-base';
import { refreshCachedEpds } from '@/lib/epd/refresh';

function args() {
  const argv = process.argv.slice(2);
  const sources: EpdSource[] = [];
  const ids: number[] = [];
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') dryRun = true;
    else if (a === '--source') {
      const s = argv[++i];
      if (!(REFRESHABLE_SOURCES as readonly string[]).includes(s)) throw new Error(`--source must be one of ${REFRESHABLE_SOURCES.join(', ')}`);
      sources.push(s as EpdSource);
    } else if (a === '--id') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n)) throw new Error('--id needs an EPD id');
      ids.push(n);
    } else throw new Error(`unknown argument ${a}`);
  }
  return { sources, ids, dryRun };
}

async function main() {
  const { sources, ids, dryRun } = args();
  const report = await refreshCachedEpds({ sources, ids }, { dryRun });
  for (const i of report.items) {
    const v = i.versionNumber ? ` v${i.versionNumber}` : '';
    const extra = i.replacedBy ? ` → #${i.replacedBy.id} ${i.replacedBy.externalId}` : i.message ? ` (${i.message})` : '';
    console.log(`#${i.id} ${i.source}:${i.externalId} ${i.outcome}${v}${i.expired ? ' EXPIRED' : ''}${extra}`);
  }
  console.log(
    `${dryRun ? '[dry run] ' : ''}${report.items.length} EPDs: ` +
      Object.entries(report.counts).map(([k, n]) => `${n} ${k}`).join(', ') +
      `; ${report.expired} expired`
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeQuarry().catch(() => {});
    await client.end();
  });
