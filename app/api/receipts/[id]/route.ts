import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { receipts } from '@/lib/db/schema';
import { HttpError, handle, parseId } from '@/lib/auth/team';
import { safeEqualHex } from '@/lib/receipt/canonical';
import { toEnvelope } from '@/lib/receipt/service';

/** Receipt JSON download. Public with the receipt's sha256 as capability key (?k=). */
export const GET = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const id = parseId((await params).id);
  const k = new URL(req.url).searchParams.get('k') ?? '';
  const [rec] = await db.select().from(receipts).where(eq(receipts.id, id));
  if (!rec || !safeEqualHex(k, rec.sha256)) throw new HttpError(404, 'Receipt not found');
  const body = JSON.stringify(toEnvelope(rec), null, 2);
  return new NextResponse(body, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="carbon-receipt-${rec.id}.json"`,
    },
  });
});
