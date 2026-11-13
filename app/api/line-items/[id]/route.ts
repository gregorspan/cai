import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { lineItems } from '@/lib/db/schema';
import { HttpError, handle, parseId, requireLineItem, requireTeam } from '@/lib/auth/team';
import { recalculateVariant, resolveVersionId } from '@/lib/variants/calc';

const bodySchema = z
  .object({
    thickness_m: z.number().positive().max(10).optional(),
    density_kg_m3: z.number().min(5).max(25_000).optional(),
    quantity: z.number().positive().finite().optional(),
  })
  .refine((b) => b.thickness_m !== undefined || b.density_kg_m3 !== undefined || b.quantity !== undefined, 'Nothing to update');

/**
 * Missing data supplied by the user (#23): a thickness, a density, or a quantity that is missing.
 * Latest version only. Previous values and the time are kept in `raw_json.manual`; a user-supplied
 * quantity sets `source = 'manual'`. The variant is recalculated.
 */
export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { lineItem, variant } = await requireLineItem(teamId, parseId((await params).id));
  if (lineItem.modelVersionId !== (await resolveVersionId(variant.id))) {
    throw new HttpError(409, 'This line belongs to an older version of the variant, which is read-only.');
  }
  const body = bodySchema.parse(await req.json());
  if (body.quantity !== undefined && Number.isFinite(lineItem.quantity) && lineItem.quantity > 0) {
    throw new HttpError(400, 'This line already has a quantity from the import. Correct it in the source file and upload a new version.');
  }
  const at = new Date().toISOString();
  const raw = (lineItem.rawJson ?? {}) as Record<string, unknown>;
  const manual: Record<string, unknown> = { ...((raw.manual as Record<string, unknown> | undefined) ?? {}) };
  const set: Partial<typeof lineItems.$inferInsert> = {};
  if (body.thickness_m !== undefined) {
    manual.thickness_m = { value: body.thickness_m, previous: lineItem.thicknessM, at };
    set.thicknessM = body.thickness_m;
  }
  if (body.density_kg_m3 !== undefined) {
    manual.density_kg_m3 = { value: body.density_kg_m3, previous: lineItem.densityKgM3, at };
    set.densityKgM3 = body.density_kg_m3;
  }
  if (body.quantity !== undefined) {
    manual.quantity = { value: body.quantity, previous: lineItem.quantity, at };
    set.quantity = body.quantity;
    set.source = 'manual';
  }
  await db.update(lineItems).set({ ...set, rawJson: { ...raw, manual } }).where(eq(lineItems.id, lineItem.id));
  const result = await recalculateVariant(variant.id);
  return NextResponse.json({ ok: true, line: result.lines.find((l) => l.lineItemId === lineItem.id), totals: result.totals });
});
