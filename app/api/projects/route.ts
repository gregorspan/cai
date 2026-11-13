import { NextResponse } from 'next/server';
import { count, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { handle, requireTeam } from '@/lib/auth/team';
import { EntitlementError, getEntitlements } from '@/lib/entitlements';

export const GET = handle(async () => {
  const { teamId } = await requireTeam();
  const rows = await db.select().from(projects).where(eq(projects.teamId, teamId)).orderBy(desc(projects.createdAt));
  return NextResponse.json(rows);
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(200),
  building_type: z.string().trim().max(100).optional().nullable(),
  gfa_m2: z.coerce.number().positive().optional().nullable(),
});

export const POST = handle(async (req: Request) => {
  const { user, teamId } = await requireTeam();
  const body = createSchema.parse(await req.json());
  const ent = await getEntitlements(teamId);
  const [{ n }] = await db.select({ n: count() }).from(projects).where(eq(projects.teamId, teamId));
  if (n >= ent.maxProjects) throw new EntitlementError(`The Free plan includes ${ent.maxProjects} project. Upgrade to Studio for unlimited projects.`);
  const [p] = await db
    .insert(projects)
    .values({ teamId, name: body.name, buildingType: body.building_type ?? null, gfaM2: body.gfa_m2 ?? null, createdBy: user.id })
    .returning();
  return NextResponse.json(p, { status: 201 });
});
