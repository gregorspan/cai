'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Leaf, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

type Swap = { lineItemIds: number[]; alternative: { quarryProductId: number | null } };

/**
 * One click: run the optimizer on a variant (20 % target, Slovenian suppliers, valid EPDs) and save all proposed swaps as a new
 * variant. The source variant is never changed.
 */
export function GreenerButton({ variantId, projectId, label = 'Create a lower-carbon version' }: { variantId: number; projectId: number; label?: string }) {
  const router = useRouter();
  const [step, setStep] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function run() {
    setMessage(null);
    setStep('Searching for lower-carbon materials… (about a minute)');
    const res = await fetch(`/api/variants/${variantId}/optimize`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ target_reduction_pct: 20 }) });
    const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    if (!res.ok) {
      setStep(null);
      return setMessage(body.error ?? 'Optimizer failed');
    }
    const swaps = (body.swaps as Swap[])
      .filter((s) => s.alternative.quarryProductId)
      .map((s) => ({ lineItemIds: s.lineItemIds, quarryProductId: s.alternative.quarryProductId! }));
    if (!swaps.length) {
      setStep(null);
      return setMessage('No functionally equivalent lower-carbon materials from Slovenian suppliers with a valid EPD were found for the biggest sources. Try the optimizer tab to include neighbouring countries.');
    }
    setStep(`Saving ${swaps.length} swap${swaps.length === 1 ? '' : 's'} as a new variant…`);
    const res2 = await fetch(`/api/variants/${variantId}/apply-swaps`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ swaps }) });
    const body2 = await res2.json().catch(() => ({ error: `HTTP ${res2.status}` }));
    setStep(null);
    if (!res2.ok) return setMessage(body2.error ?? 'Could not create the variant');
    router.push(`/projects/${projectId}/variants/${body2.variantId}`);
  }

  return (
    <div className="space-y-1">
      <Button onClick={run} disabled={!!step}>
        {step ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Leaf className="mr-1 h-4 w-4" />}
        {label}
      </Button>
      {step && <p className="text-xs text-gray-500" aria-live="polite">{step}</p>}
      {message && <p className="text-xs text-amber-800">{message}</p>}
    </div>
  );
}
