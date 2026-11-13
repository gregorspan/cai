'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setIncludeBiogenic } from '@/app/(dashboard)/projects/biogenic-actions';

/**
 * Global "Include biogenic carbon" switch. On = GWP-total; off = GWP-fossil + GWP-luluc for lines
 * whose EPD declares the split. Only the display changes: stored results and receipts stay GWP-total.
 */
export function BiogenicToggle({ on }: { on: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <label
      className="inline-flex cursor-pointer items-center gap-2 text-sm text-gray-700"
      title="On: GWP-total (incl. biogenic carbon). Off: GWP-fossil + GWP-luluc where the EPD declares the split. Lines without a split use GWP-total either way."
    >
      <input
        type="checkbox"
        className="h-4 w-4 accent-gray-900"
        checked={on}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.checked;
          start(async () => {
            await setIncludeBiogenic(next);
            router.refresh();
          });
        }}
      />
      Include biogenic carbon
      {pending && <span className="text-xs text-gray-400">updating…</span>}
    </label>
  );
}
