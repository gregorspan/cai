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
  const { target_reduction_pct } = z.object({ target_reduction_pct: z.number().min(1).max(90) }).parse(await req.json());
  return NextResponse.json(await optimizeVariant(variant.id, teamId, target_reduction_pct));
});
