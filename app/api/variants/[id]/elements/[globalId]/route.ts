import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { variants } from '@/lib/db/schema';
import { HttpError, handle, parseId, requireTeam, requireVariant } from '@/lib/auth/team';
import { EntitlementError, getEntitlements } from '@/lib/entitlements';
import { applyElementChange, elementOptions, isCustomVariant } from '@/lib/mix/store';

export const maxDuration = 120;

type Ctx = { params: Promise<{ id: string; globalId: string }> };

/** Options for one element: its current lines and the same element in the project's other variants. */
export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const { teamId } = await requireTeam();
  const p = await params;
  const { variant } = await requireVariant(teamId, parseId(p.id));
  return NextResponse.json(await elementOptions(variant.id, variant.projectId, decodeURIComponent(p.globalId)));
});

const epdChoice = z.discriminatedUnion('source', [
  z.object({ source: z.literal('quarry'), quarryProductId: z.number().int().positive() }),
  z.object({ source: z.literal('soda4lca'), externalId: z.string().regex(/^[0-9a-f-]{36}(:\d+\.\d+\.\d+)?$/i) }),
  z.object({ source: z.literal('epd'), epdId: z.number().int().positive() }),
]);
const bodySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('buildup'), fromVariantId: z.number().int().positive() }),
  z.object({ kind: z.literal('epd'), lineItemId: z.number().int().positive(), epd: epdChoice }),
]);

/**
 * Changes the element's material. An imported variant is copied into "<name> – custom" first;
 * a custom variant gets a new version. Imported variants are never changed.
 */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { teamId } = await requireTeam();
  const p = await params;
  const { variant } = await requireVariant(teamId, parseId(p.id));
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? 'Invalid request');
  if (!(await isCustomVariant(variant.id))) {
    const ent = await getEntitlements(teamId);
    const n = (await db.select({ id: variants.id }).from(variants).where(eq(variants.projectId, variant.projectId))).length;
    if (n >= ent.maxVariants) throw new EntitlementError(`The Free plan includes ${ent.maxVariants} variants. Upgrade to Studio to mix materials per element.`);
  }
  const globalId = decodeURIComponent(p.globalId);
  const out = await applyElementChange(teamId, variant.id, { ...parsed.data, globalId });
  return NextResponse.json(out, { status: out.created ? 201 : 200 });
});
