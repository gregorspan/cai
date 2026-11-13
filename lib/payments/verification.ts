import { eq } from 'drizzle-orm';
import type Stripe from 'stripe';
import { db } from '@/lib/db/drizzle';
import { receipts } from '@/lib/db/schema';
import { requireEnv } from '@/lib/env';
import { stripe } from './stripe';

/** One-time payment that unlocks the downloadable verification report of one receipt. */
export async function createVerificationCheckout(receipt: { id: number; sha256: string }) {
  const base = requireEnv('BASE_URL');
  const verifyUrl = `${base}/verify?r=${receipt.id}&k=${receipt.sha256}`;
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    line_items: [{ price: requireEnv('STRIPE_PRICE_VERIFICATION'), quantity: 1 }],
    metadata: { receipt_id: String(receipt.id) },
    payment_intent_data: { metadata: { receipt_id: String(receipt.id) } },
    success_url: `${verifyUrl}&paid=1`,
    cancel_url: verifyUrl,
  });
  return session.url!;
}

/** Webhook: checkout.session.completed with metadata.receipt_id → receipts.verify_paid = true. */
export async function handleVerificationCheckout(session: Stripe.Checkout.Session): Promise<boolean> {
  const id = Number(session.metadata?.receipt_id);
  if (session.mode !== 'payment' || !Number.isInteger(id) || id <= 0) return false;
  if (session.payment_status !== 'paid' && session.payment_status !== 'no_payment_required') return false;
  await db.update(receipts).set({ verifyPaid: true }).where(eq(receipts.id, id));
  return true;
}
