import { pageTeam, pricedMaterials } from '@/lib/views';
import { PricesClient } from './prices-client';

export const dynamic = 'force-dynamic';

export default async function PricesPage() {
  const { teamId } = await pageTeam();
  const rows = await pricedMaterials(teamId);
  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8">
      <h1 className="text-2xl font-semibold text-gray-900">Material prices</h1>
      <p className="mt-1 text-sm text-gray-600">Prices per bill-of-quantities unit, used by the optimizer for cost deltas. Only EPDs used in your variants are listed; a swap shows a cost delta only when both materials have a price.</p>
      <PricesClient rows={rows} />
    </main>
  );
}
