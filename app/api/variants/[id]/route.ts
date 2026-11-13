import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { variants } from '@/lib/db/schema';
import { handle, parseId, requireTeam, requireVariant } from '@/lib/auth/team';

export const DELETE = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { variant } = await requireVariant(teamId, parseId((await params).id));
  await db.delete(variants).where(eq(variants.id, variant.id));
  return NextResponse.json({ ok: true });
});
