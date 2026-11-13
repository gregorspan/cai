import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { receipts } from '@/lib/db/schema';
import { HttpError, handle } from '@/lib/auth/team';
import { optionalEnv } from '@/lib/env';
import { parseBoq } from '@/lib/import/boq';
import { canonicalize, safeEqualHex, sha256Hex } from '@/lib/receipt/canonical';
import { makeEpdLookup, toEnvelope } from '@/lib/receipt/service';
import { parseEnvelope, verifyReceipt } from '@/lib/receipt/verify';

export const maxDuration = 120;
const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Public verifier. Accepts multipart { receipt: file (JSON), boq?: file (xlsx) } or
 * JSON { r, k } to verify a stored receipt by id + sha256.
 */
export const POST = handle(async (req: Request) => {
  let raw: unknown;
  let boqRows: { rowIndex: number; quantity: number; unit: string }[] | null = null;
  let receiptRow: typeof receipts.$inferSelect | null = null;

  if ((req.headers.get('content-type') ?? '').includes('multipart/form-data')) {
    const form = await req.formData();
    const file = form.get('receipt');
    if (!(file instanceof File) || file.size === 0) throw new HttpError(400, 'Upload a receipt JSON file');
    if (file.size > MAX_BYTES) throw new HttpError(413, 'Receipt must be under 10 MB');
    try {
      raw = JSON.parse(await file.text());
    } catch {
      throw new HttpError(400, 'The receipt is not valid JSON');
    }
    const boq = form.get('boq');
    if (boq instanceof File && boq.size > 0) {
      if (boq.size > 25 * 1024 * 1024) throw new HttpError(413, 'Bill of quantities must be under 25 MB');
      const parsed = await parseBoq(new Uint8Array(await boq.arrayBuffer()));
      boqRows = parsed.items.map((i) => ({ rowIndex: i.rowIndex, quantity: i.quantity, unit: i.unit }));
    }
  } else {
    const { r, k } = (await req.json()) as { r?: number; k?: string };
    const [rec] = r ? await db.select().from(receipts).where(eq(receipts.id, Number(r))) : [];
    if (!rec || !safeEqualHex(k ?? '', rec.sha256)) throw new HttpError(404, 'Receipt not found');
    receiptRow = rec;
    raw = toEnvelope(rec);
  }

  const parsed = parseEnvelope(raw);
  if (!parsed.ok) throw new HttpError(400, parsed.error);
  const report = await verifyReceipt(parsed.envelope, {
    secret: optionalEnv('RECEIPT_HMAC_SECRET'),
    lookupEpd: makeEpdLookup({ live: true }),
    boqRows,
  });

  // Offer the paid PDF only for receipts we issued and that are unchanged.
  if (!receiptRow && parsed.envelope.receipt_id) {
    const [rec] = await db.select().from(receipts).where(eq(receipts.id, parsed.envelope.receipt_id));
    // The payload itself must hash to the stored receipt (the envelope's claimed sha256 is not enough).
    if (rec && safeEqualHex(sha256Hex(canonicalize(parsed.envelope.payload)), rec.sha256)) receiptRow = rec;
  }
  return NextResponse.json({
    report,
    receipt: receiptRow ? { id: receiptRow.id, k: receiptRow.sha256, verifyPaid: receiptRow.verifyPaid } : null,
  });
});
