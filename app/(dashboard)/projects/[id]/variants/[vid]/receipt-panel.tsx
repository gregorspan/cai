'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Banner } from '@/components/carbon/ui';

type R = { id: number; sha256: string; signed: boolean; createdAt: string; verifyPaid: boolean };

export function ReceiptPanel({ variantId, ready, signed, hasModel, receipts }: { variantId: number; ready: boolean; signed: boolean; hasModel: boolean; receipts: R[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<number | null>(null);

  async function generate() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/variants/${variantId}/receipt`, { method: 'POST' });
    const body = await res.json();
    setBusy(false);
    if (!res.ok) return setError(body.error);
    router.refresh();
  }
  const verifyLink = (r: R) => `${window.location.origin}/verify?r=${r.id}&k=${r.sha256}`;

  return (
    <section className="space-y-4">
      <div className="rounded-xl border bg-white p-4 space-y-2">
        <p className="text-sm text-gray-700">
          Like a till receipt for your carbon number. A client, auditor or certifier can check it on the{' '}
          <a href="/verify" className="underline">Verify page</a> without an account; any changed value is shown.
        </p>
        <details className="text-xs text-gray-500">
          <summary className="cursor-pointer">Technical details</summary>
          <p className="mt-1">
          Technical: a carbon receipt traces every kg CO₂e to its line item, IFC element(s), quantity, unit conversion, EPD and stage value. It is canonical JSON with a SHA-256 hash{signed ? ' and an HMAC signature' : ''}.
          </p>
        {hasModel && (
          <p className="mt-1">
            Carbon passport: “Download carbon IFC” returns your model with a <code>Pset_CarbonArchitect</code> property set on each element of the receipt (GWP A1–A3, A–C, D, EPD, match confidence, receipt hash), so the numbers travel with the model into any BIM tool. Geometry is not changed.
          </p>
        )}
        </details>
        {!signed && <Banner>Free plan: receipts are marked “unsigned – free plan” (no HMAC) and contain A1–A3 only. <a href="/pricing" className="underline">Upgrade to Studio</a> for signed receipts.</Banner>}
        <Button onClick={generate} disabled={busy || !ready}>{busy ? 'Generating…' : 'Generate receipt'}</Button>
        {!ready && <span className="ml-2 text-xs text-gray-500">Finish matching first.</span>}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
      {receipts.length > 0 && (
        <ul className="divide-y rounded-xl border bg-white">
          {receipts.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
              <div>
                <div className="font-medium">Receipt #{r.id} {r.signed ? '· signed' : '· unsigned – free plan'}</div>
                <div className="font-mono text-xs text-gray-500">{new Date(r.createdAt).toLocaleString()} · sha256 {r.sha256.slice(0, 16)}…</div>
              </div>
              <div className="flex gap-2">
                <a href={`/api/receipts/${r.id}?k=${r.sha256}`} className="rounded-md border px-3 py-1.5 text-sm hover:bg-gray-50">Download JSON</a>
                {hasModel && (
                  <a
                    href={`/api/receipts/${r.id}/carbon-ifc`}
                    title="Your IFC model with Pset_CarbonArchitect (GWP, EPD, receipt hash) on every element of this receipt"
                    className="rounded-md border px-3 py-1.5 text-sm hover:bg-gray-50"
                  >
                    Download carbon IFC
                  </a>
                )}
                <Button size="sm" variant="outline" onClick={async () => { await navigator.clipboard.writeText(verifyLink(r)); setCopied(r.id); setTimeout(() => setCopied(null), 1500); }}>
                  {copied === r.id ? 'Copied' : 'Copy verify link'}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
