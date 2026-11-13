import { NextResponse } from 'next/server';
import { handle, parseId, requireTeam, requireVariant } from '@/lib/auth/team';
import { energyForVariants, energyPutSchema, saveEnergy } from '@/lib/wholelife/store';

/** Annual delivered energy of a variant (whole-life comparison, #16). */
export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { variant } = await requireVariant(teamId, parseId((await params).id));
  return NextResponse.json({ rows: (await energyForVariants([variant.id])).get(variant.id) ?? [] });
});

/** Replaces the variant's energy rows. An empty list means "not entered" (B6 excluded), not zero. */
export const PUT = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { variant } = await requireVariant(teamId, parseId((await params).id));
  const body = energyPutSchema.parse(await req.json());
  return NextResponse.json({ rows: await saveEnergy(variant.id, body.rows) });
});
