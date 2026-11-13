import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { receipts } from '@/lib/db/schema';
import { HttpError, handle, parseId } from '@/lib/auth/team';
import { optionalEnv } from '@/lib/env';
import { safeEqualHex } from '@/lib/receipt/canonical';
import { makeEpdLookup, toEnvelope } from '@/lib/receipt/service';
import { verifyReceipt } from '@/lib/receipt/verify';
import { verificationReportPdf } from '@/lib/receipt/report';

export const maxDuration = 120;

/** Downloadable PDF verification report, unlocked by the one-time Verification payment. */
export const GET = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const id = parseId((await params).id);
  const k = new URL(req.url).searchParams.get('k') ?? '';
  const [rec] = await db.select().from(receipts).where(eq(receipts.id, id));
  if (!rec || !safeEqualHex(k, rec.sha256)) throw new HttpError(404, 'Receipt not found');
  if (!rec.verifyPaid) throw new HttpError(402, 'The PDF report requires the one-time Verification payment');
  const env = toEnvelope(rec);
  const now = new Date();
  const report = await verifyReceipt(env, { secret: optionalEnv('RECEIPT_HMAC_SECRET'), lookupEpd: makeEpdLookup({ live: true }), now });
  return new NextResponse(Buffer.from(verificationReportPdf(env, report, now)), {
    headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="verification-receipt-${rec.id}.pdf"` },
  });
});
