import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { receipts } from '@/lib/db/schema';
import { HttpError, handle, parseId } from '@/lib/auth/team';
import { safeEqualHex } from '@/lib/receipt/canonical';
import { createVerificationCheckout } from '@/lib/payments/verification';

export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const id = parseId((await params).id);
  const { k } = (await req.json()) as { k?: string };
  const [rec] = await db.select().from(receipts).where(eq(receipts.id, id));
  if (!rec || !safeEqualHex(k ?? '', rec.sha256)) throw new HttpError(404, 'Receipt not found');
  if (rec.verifyPaid) return NextResponse.json({ paid: true });
  return NextResponse.json({ url: await createVerificationCheckout(rec) });
});
