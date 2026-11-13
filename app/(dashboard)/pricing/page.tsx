import Link from 'next/link';
import { Check } from 'lucide-react';
import { checkoutAction } from '@/lib/payments/actions';
import { stripe } from '@/lib/payments/stripe';
import { SubmitButton } from './submit-button';

export const revalidate = 3600;

async function studioPrice() {
  const id = process.env.STRIPE_PRICE_STUDIO_MONTHLY;
  if (!id || !process.env.STRIPE_SECRET_KEY) return { id, amount: null as number | null, currency: 'eur', interval: 'month', trial: 14 };
  try {
    const p = await stripe.prices.retrieve(id);
    return { id, amount: p.unit_amount, currency: p.currency, interval: p.recurring?.interval ?? 'month', trial: p.recurring?.trial_period_days ?? 0 };
  } catch {
    return { id, amount: null, currency: 'eur', interval: 'month', trial: 14 };
  }
}

export default async function PricingPage() {
  const studio = await studioPrice();
  const money = (n: number | null, c: string) => (n === null ? '–' : (n / 100).toLocaleString('en-US', { style: 'currency', currency: c.toUpperCase() }));
  return (
    <main className="mx-auto max-w-4xl px-4 py-12">
      <h1 className="text-center text-3xl font-semibold text-gray-900">Pricing</h1>
      <div className="mt-10 grid gap-8 md:grid-cols-2">
        <Card name="Free" price="€0" sub="forever" features={['1 project, 3 variants', 'Product stage A1–A3', 'EPD matching via Quarry', 'Receipts marked “unsigned – free plan”']}>
          <Link href="/sign-up" className="inline-flex w-full justify-center rounded-full border px-4 py-2 text-sm font-medium hover:bg-gray-50">Start free</Link>
        </Card>
        <Card name="Studio" price={money(studio.amount, studio.currency)} sub={`per ${studio.interval}${studio.trial ? ` · ${studio.trial}-day trial` : ''}`} features={['Unlimited projects and variants', 'All life-cycle stages A1–C4 + D', 'Optimizer with material swaps', 'Signed (HMAC) carbon receipts']}>
          {studio.id ? (
            <form action={checkoutAction}>
              <input type="hidden" name="priceId" value={studio.id} />
              <SubmitButton />
            </form>
          ) : (
            <p className="text-sm text-red-600">STRIPE_PRICE_STUDIO_MONTHLY is not configured.</p>
          )}
        </Card>
      </div>
      <p className="mt-8 text-center text-sm text-gray-600">Receipt verification: the full report is free on <Link href="/verify" className="underline">/verify</Link>; the downloadable PDF report is a one-time payment per receipt.</p>
    </main>
  );
}

function Card({ name, price, sub, features, children }: { name: string; price: string; sub: string; features: string[]; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border bg-white p-6">
      <h2 className="text-xl font-medium text-gray-900">{name}</h2>
      <p className="mt-2 text-4xl font-medium text-gray-900">{price} <span className="text-base font-normal text-gray-500">{sub}</span></p>
      <ul className="my-6 space-y-3">
        {features.map((f) => (
          <li key={f} className="flex items-start text-sm text-gray-700"><Check className="mr-2 mt-0.5 h-4 w-4 flex-shrink-0 text-[#1baf7a]" />{f}</li>
        ))}
      </ul>
      {children}
    </div>
  );
}
