import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handle, parseId, requireTeam, requireVariant } from '@/lib/auth/team';
import { EntitlementError, getEntitlements } from '@/lib/entitlements';
import { optimizeVariant } from '@/lib/optimize/optimizer';

export const maxDuration = 300;

export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { variant } = await requireVariant(teamId, parseId((await params).id));
  if (!(await getEntitlements(teamId)).optimizer) throw new EntitlementError('The optimizer is part of the Studio plan.');
  const body = z
    .object({
      target_reduction_pct: z.number().min(1).max(90),
      // Supplier filter (#6): Slovenian manufacturers only by default, optionally plus AT, IT, HR, HU.
      slovenian_only: z.boolean().default(true),
      include_neighbours: z.boolean().default(false),
    })
    .parse(await req.json());
  return NextResponse.json(
    await optimizeVariant(variant.id, teamId, body.target_reduction_pct, {
      slovenianOnly: body.slovenian_only,
      includeNeighbours: body.include_neighbours,
    })
  );
});
