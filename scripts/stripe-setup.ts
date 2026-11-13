/**
 * Creates (or finds) the Stripe test-mode products/prices for CarbonArchitect and prints
 * the env lines to paste into .env. Idempotent via price lookup keys.
 *   pnpm stripe:setup
 */
import 'dotenv/config';
import Stripe from 'stripe';

const key = process.env.STRIPE_SECRET_KEY;
if (!key?.startsWith('sk_test_')) {
  console.error('STRIPE_SECRET_KEY must be a test-mode key (sk_test_…). Test mode only.');
  process.exit(1);
}
const stripe = new Stripe(key, { apiVersion: '2025-04-30.basil' });

async function ensurePrice(lookupKey: string, product: Stripe.ProductCreateParams, price: Omit<Stripe.PriceCreateParams, 'product' | 'lookup_key'>) {
  const existing = await stripe.prices.list({ lookup_keys: [lookupKey], active: true });
  if (existing.data[0]) return existing.data[0].id;
  const p = await stripe.products.create(product);
  const pr = await stripe.prices.create({ ...price, product: p.id, lookup_key: lookupKey });
  return pr.id;
}

async function main() {
  const studio = await ensurePrice(
    'cai_studio_monthly',
    { name: 'Studio', description: 'Unlimited projects, all life-cycle stages, optimizer, signed carbon receipts' },
    { unit_amount: 4900, currency: 'eur', recurring: { interval: 'month', trial_period_days: 14 } }
  );
  const verification = await ensurePrice(
    'cai_receipt_verification',
    { name: 'Receipt verification report', description: 'Downloadable PDF verification report for one carbon receipt' },
    { unit_amount: 1900, currency: 'eur' }
  );
  console.log(`STRIPE_PRICE_STUDIO_MONTHLY=${studio}\nSTRIPE_PRICE_VERIFICATION=${verification}`);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
