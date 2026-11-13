import { cookies } from 'next/headers';
import { DEFAULT_UNCERTAINTY, MONTE_CARLO_RUNS, UNCERTAINTY_COOKIE, uncertaintyFromCookie } from '@/lib/calc/uncertainty';
import { pageTeam } from '@/lib/views';
import { UncertaintyForm } from './uncertainty-form';

export const dynamic = 'force-dynamic';

export default async function UncertaintyPage() {
  await pageTeam();
  const settings = uncertaintyFromCookie((await cookies()).get(UNCERTAINTY_COOKIE)?.value);
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8">
      <h1 className="text-2xl font-semibold text-gray-900">Uncertainty ranges</h1>
      <p className="mt-1 text-sm text-gray-600">
        The project comparison runs {MONTE_CARLO_RUNS.toLocaleString('en-US')} Monte Carlo scenarios. In each, every input is varied within the range below (triangular distribution, most likely value = the stated value), and the chart shows the P5–P95 band. These ranges only affect the bands and the &ldquo;lower in N % of runs&rdquo; lines; the calculated totals and receipts never change. They are saved in this browser.
      </p>
      <UncertaintyForm settings={settings} defaults={DEFAULT_UNCERTAINTY} />
    </main>
  );
}
