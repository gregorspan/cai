/**
 * Demo seed (idempotent): demo user + team, project "Stavba M" with the three hackathon
 * variants imported from data/hackathon/, EPD matching once against live Quarry
 * (all fetched EPDs are stored in the DB, so the demo also works offline). Then fills the
 * whole-life, certification and sustainability pages with labelled demo inputs (scripts/demo-extras.ts),
 * only where nothing was entered yet.
 *
 *   pnpm seed:demo            # import + match
 *   pnpm seed:demo --studio   # also put the demo team on Studio (local demo only, bypasses Stripe)
 *   pnpm seed:demo --gfa 320  # set the project's gross floor area (m²)
 *   pnpm seed:demo --reset-extras  # rewrite the demo whole-life, certification and sustainability inputs
 */
import 'dotenv/config';
import { existsSync, readFileSync } from 'node:fs';
import { and, eq } from 'drizzle-orm';
import { db, client } from '@/lib/db/drizzle';
import { projects, teamMembers, teams, users, variantModels, variants } from '@/lib/db/schema';
import { hashPassword } from '@/lib/auth/session';
import { importVariant } from '@/lib/variants/import';
import { runMatchBatch } from '@/lib/match/batch';
import { recalculateVariant } from '@/lib/variants/calc';
import { closeQuarry } from '@/lib/quarry/client';
import { seedDemoExtras } from './demo-extras';

const DEMO_EMAIL = 'demo@carbonarchitect.local';
const DEMO_PASSWORD = 'demo1234';
const TEAM = 'CarbonArchitect Demo';
const PROJECT = 'Stavba M';
const VARIANTS = [
  { name: 'A – beton', key: 'A_beton' },
  { name: 'B – opeka', key: 'B_opeka' },
  { name: 'C – les', key: 'C_les' },
];

function arg(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] ?? '' : null;
}

async function ensureTeam() {
  let [user] = await db.select().from(users).where(eq(users.email, DEMO_EMAIL));
  if (!user) {
    [user] = await db.insert(users).values({ email: DEMO_EMAIL, name: 'Demo', passwordHash: await hashPassword(DEMO_PASSWORD), role: 'owner' }).returning();
    console.log(`created user ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
  }
  const [member] = await db.select().from(teamMembers).where(eq(teamMembers.userId, user.id));
  if (member) return { user, teamId: member.teamId };
  const [team] = await db.insert(teams).values({ name: TEAM }).returning();
  await db.insert(teamMembers).values({ teamId: team.id, userId: user.id, role: 'owner' });
  console.log(`created team "${TEAM}"`);
  return { user, teamId: team.id };
}

async function main() {
  const { user, teamId } = await ensureTeam();
  if (process.argv.includes('--studio')) {
    await db.update(teams).set({ planName: 'Studio (demo)', subscriptionStatus: 'trialing' }).where(eq(teams.id, teamId));
    console.log('demo team set to Studio (local demo only)');
  }
  const gfaArg = arg('--gfa');
  const gfa = gfaArg ? Number(gfaArg) : null;
  if (gfaArg !== null && !(gfa! > 0)) throw new Error('--gfa needs a positive number');

  let [project] = await db.select().from(projects).where(and(eq(projects.teamId, teamId), eq(projects.name, PROJECT)));
  if (!project) {
    // GFA is not in the hackathon files; it stays null unless given with --gfa.
    [project] = await db.insert(projects).values({ teamId, name: PROJECT, buildingType: 'Residential (hackathon model)', gfaM2: gfa, createdBy: user.id }).returning();
    console.log(`created project "${PROJECT}"`);
  } else if (gfa) {
    await db.update(projects).set({ gfaM2: gfa }).where(eq(projects.id, project.id));
  }

  const ids: { id: number; name: string; key: string }[] = [];
  for (const v of VARIANTS) {
    let [row] = await db.select().from(variants).where(and(eq(variants.projectId, project.id), eq(variants.name, v.name)));
    if (!row) {
      const boqName = `popis_Stavba_M_${v.key}.xlsx`;
      const ifcName = `Stavba_M_${v.key}.ifc`;
      const res = await importVariant({
        projectId: project.id,
        name: v.name,
        boq: { name: boqName, data: new Uint8Array(readFileSync(`data/hackathon/${boqName}`)) },
        ifc: { name: ifcName, data: new Uint8Array(readFileSync(`data/hackathon/${ifcName}`)) },
      });
      row = res.variant;
      console.log(`imported ${v.name}: ${res.lineItems} line items, ${res.ifcElements} IFC elements${res.ifcWarning ? ` (${res.ifcWarning})` : ''}`);
    }
    ids.push({ id: row.id, name: row.name, key: v.key });
  }

  // Variants imported before models were stored (incl. optimized copies): attach the hackathon IFC for the 3D view.
  const stored = new Set((await db.select({ id: variantModels.variantId }).from(variantModels)).map((r) => r.id));
  for (const v of await db.select().from(variants).where(eq(variants.projectId, project.id))) {
    const file = v.ifcFilename ? `data/hackathon/${v.ifcFilename}` : null;
    if (stored.has(v.id) || !file || !existsSync(file)) continue;
    await db.insert(variantModels).values({ variantId: v.id, filename: v.ifcFilename!, data: readFileSync(file) });
    console.log(`${v.name}: stored 3D model ${v.ifcFilename}`);
  }

  if (!process.env.GEMINI_API_KEY) {
    await seedDemoExtras(project, user.id, ids, { reset: process.argv.includes('--reset-extras') });
    console.error('\nGEMINI_API_KEY is not set: variants were imported but EPD matching was skipped. Set it in .env and run `pnpm seed:demo` again.');
    process.exitCode = 3;
    return;
  }

  let failed = false;
  for (const v of ids) {
    const [row] = await db.select().from(variants).where(eq(variants.id, v.id));
    if (row.status === 'ready') {
      await recalculateVariant(v.id);
      console.log(`${v.name}: already matched`);
      continue;
    }
    for (let i = 0; i < 100; i++) {
      const p = await runMatchBatch(v.id, v.name, teamId);
      for (const x of p.processed) console.log(`  ${v.name} · ${x.material} → ${x.status} (${x.confidence.toFixed(2)})${x.fromCache ? ' [cache]' : ''}`);
      for (const e of p.errors) console.warn(`  ${v.name} · ${e.material}: ERROR ${e.error}`);
      if (p.quarryOffline) console.warn('  Quarry offline: using cached EPDs');
      if (p.done) {
        console.log(`${v.name}: ready (${p.matchedLines}/${p.totalLines} lines matched)`);
        break;
      }
      if (p.status === 'error' || (p.processed.length === 0 && p.errors.length > 0)) {
        console.error(`${v.name}: matching stopped with errors; re-run to continue.`);
        failed = true;
        break;
      }
    }
  }
  if (failed) process.exitCode = 1;
  await seedDemoExtras(project, user.id, ids, { reset: process.argv.includes('--reset-extras') });
  console.log(`\nLog in as ${DEMO_EMAIL} / ${DEMO_PASSWORD} → /projects`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeQuarry();
    await client.end();
  });
