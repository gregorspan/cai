import { VerifyClient } from './verify-client';

export const metadata = { title: 'Verify a carbon receipt – CarbonArchitect AI' };

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ r?: string; k?: string; paid?: string }> }) {
  const sp = await searchParams;
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-semibold text-gray-900">Verify a carbon receipt</h1>
      <p className="mt-1 text-sm text-gray-600">
        Someone sent you a carbon result? Check that it is genuine. Upload the receipt file (.json) they gave you and we redo the whole calculation
        independently: if any number was changed, you will see which one. No login needed.
      </p>
      <p className="mt-1 text-xs text-gray-500">
        Upload a receipt JSON (and optionally the bill of quantities). We check the signature, recompute every line and total, compare each EPD value with the source, and report stage coverage. No login needed.
      </p>
      <VerifyClient initialR={sp.r ? Number(sp.r) : null} initialK={sp.k ?? null} paid={sp.paid === '1'} />
    </main>
  );
}
