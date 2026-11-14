import { NextResponse } from 'next/server';
import { handle, parseId, requireTeam, requireVariant } from '@/lib/auth/team';
import { readVariantInputs } from '@/lib/sustainability/inputs';
import { saveVariantInputs } from '@/lib/sustainability/store';

/** Sustainability inputs of one scenario (#47, #57–#63). */
export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { variant } = await requireVariant(teamId, parseId((await params).id));
  return NextResponse.json({ inputs: readVariantInputs(variant.sustainability) });
});

/** Replaces the scenario's inputs. Empty values are dropped (missing, not zero). */
export const PUT = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { variant } = await requireVariant(teamId, parseId((await params).id));
  return NextResponse.json({ inputs: await saveVariantInputs(variant.id, await req.json()) });
});
