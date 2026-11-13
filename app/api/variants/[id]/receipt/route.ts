import { NextResponse } from 'next/server';
import { handle, HttpError, parseId, requireTeam, requireVariant } from '@/lib/auth/team';
import { createReceipt } from '@/lib/receipt/service';

export const POST = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { variant } = await requireVariant(teamId, parseId((await params).id));
  if (variant.status !== 'ready') throw new HttpError(409, 'Finish matching before generating a receipt');
  const { receipt, envelope } = await createReceipt(variant.id, teamId);
  return NextResponse.json({ id: receipt.id, sha256: receipt.sha256, signed: !!receipt.hmac, envelope }, { status: 201 });
});
