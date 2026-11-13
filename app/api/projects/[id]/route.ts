import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { projects, variants } from '@/lib/db/schema';
import { handle, parseId, requireProject, requireTeam } from '@/lib/auth/team';
import { recalculateVariant } from '@/lib/variants/calc';

const patchSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  building_type: z.string().trim().max(100).nullable().optional(),
  gfa_m2: z.coerce.number().positive().nullable().optional(),
});

export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const p = await requireProject(teamId, parseId((await params).id));
  const body = patchSchema.parse(await req.json());
  const [updated] = await db
    .update(projects)
    .set({ name: body.name ?? p.name, buildingType: body.building_type === undefined ? p.buildingType : body.building_type, gfaM2: body.gfa_m2 === undefined ? p.gfaM2 : body.gfa_m2 })
    .where(eq(projects.id, p.id))
    .returning();
  // per-m² values are computed on read; refresh stored results anyway
  for (const v of await db.select({ id: variants.id }).from(variants).where(eq(variants.projectId, p.id))) await recalculateVariant(v.id);
  return NextResponse.json(updated);
});
