import { NextResponse } from 'next/server';
import { inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { lineItems } from '@/lib/db/schema';
import { HttpError, handle, parseId, requireTeam, requireVariant } from '@/lib/auth/team';
import { EntitlementError, getEntitlements } from '@/lib/entitlements';
import { applySwapsSchema, createOptimizedVariant } from '@/lib/optimize/optimizer';

export const maxDuration = 120;

export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { variant } = await requireVariant(teamId, parseId((await params).id));
  if (!(await getEntitlements(teamId)).optimizer) throw new EntitlementError('The optimizer is part of the Studio plan.');
  const { swaps } = applySwapsSchema.parse(await req.json());
  const ids = [...new Set(swaps.flatMap((s) => s.lineItemIds))];
  const owned = await db.select({ id: lineItems.id, v: lineItems.variantId }).from(lineItems).where(inArray(lineItems.id, ids));
  if (owned.length !== ids.length || owned.some((o) => o.v !== variant.id)) throw new HttpError(400, 'Swaps reference lines of another variant');
  const newId = await createOptimizedVariant(variant.id, swaps);
  return NextResponse.json({ variantId: newId, projectId: variant.projectId }, { status: 201 });
});
