import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { materialPrices } from '@/lib/db/schema';
import { handle, requireTeam } from '@/lib/auth/team';
import { CANONICAL_UNITS } from '@/lib/calc/units';

const putSchema = z.object({
  material_key: z.string().min(1).max(300),
  unit: z.enum(CANONICAL_UNITS),
  eur_per_unit: z.number().nonnegative().nullable(),
});

export const PUT = handle(async (req: Request) => {
  const { teamId } = await requireTeam();
  const b = putSchema.parse(await req.json());
  const where = and(eq(materialPrices.teamId, teamId), eq(materialPrices.materialKey, b.material_key));
  if (b.eur_per_unit === null) {
    await db.delete(materialPrices).where(where);
    return NextResponse.json({ ok: true });
  }
  await db
    .insert(materialPrices)
    .values({ teamId, materialKey: b.material_key, unit: b.unit, eurPerUnit: b.eur_per_unit })
    .onConflictDoUpdate({ target: [materialPrices.teamId, materialPrices.materialKey], set: { unit: b.unit, eurPerUnit: b.eur_per_unit } });
  return NextResponse.json({ ok: true });
});
