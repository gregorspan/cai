'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, MinusCircle, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Banner } from '@/components/carbon/ui';
import { fmtKg } from '@/lib/format';

type Check = { id: string; title: string; status: 'pass' | 'fail' | 'warn' | 'skipped'; issues: string[]; notes: string[] };
type Report = { verified: boolean; issueCount: number; checks: Check[]; summary: { lines: number; totalA1A3: number | null; project: string | null; variant: string | null } };
type ReceiptRef = { id: number; k: string; verifyPaid: boolean } | null;

const ICON = {
  pass: <CheckCircle2 className="h-4 w-4 text-green-600" aria-label="pass" />,
  fail: <AlertTriangle className="h-4 w-4 text-red-600" aria-label="fail" />,
  warn: <Info className="h-4 w-4 text-amber-600" aria-label="note" />,
  skipped: <MinusCircle className="h-4 w-4 text-gray-400" aria-label="skipped" />,
};

export function VerifyClient({ initialR, initialK, paid }: { initialR: number | null; initialK: string | null; paid: boolean }) {
  const [report, setReport] = useState<Report | null>(null);
  const [receipt, setReceipt] = useState<ReceiptRef>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loaded = useRef(false);

  async function handle(res: Response) {
    const body = await res.json();
    setBusy(false);
    if (!res.ok) return setError(body.error ?? 'Verification failed');
    setReport(body.report);
    setReceipt(body.receipt);
  }

  useEffect(() => {
    if (loaded.current || !initialR || !initialK) return;
    loaded.current = true;
    setBusy(true);
    fetch('/api/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ r: initialR, k: initialK }) }).then(handle);
  }, [initialR, initialK]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setReport(null);
    await handle(await fetch('/api/verify', { method: 'POST', body: new FormData(e.currentTarget) }));
  }

  async function buyReport() {
    if (!receipt) return;
    const res = await fetch(`/api/receipts/${receipt.id}/verification-checkout`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ k: receipt.k }) });
    const body = await res.json();
    if (!res.ok) return setError(body.error);
    if (body.url) window.location.href = body.url;
    else setReceipt({ ...receipt, verifyPaid: true });
  }

  return (
    <div className="mt-6 space-y-6">
      <form onSubmit={onSubmit} className="grid gap-3 rounded-xl border bg-white p-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
        <div>
          <Label htmlFor="receipt">Receipt JSON *</Label>
          <Input id="receipt" name="receipt" type="file" accept="application/json,.json" required />
        </div>
        <div>
          <Label htmlFor="boq">Bill of quantities (optional)</Label>
          <Input id="boq" name="boq" type="file" accept=".xlsx" />
        </div>
        <Button type="submit" disabled={busy}>{busy ? 'Verifying…' : 'Verify'}</Button>
      </form>
      {error && <Banner tone="red">{error}</Banner>}
      {paid && <Banner tone="green">Payment received. The PDF report unlocks as soon as Stripe confirms it (refresh in a few seconds).</Banner>}

      {report && (
        <section className="space-y-4">
          <div className={`rounded-xl border p-5 ${report.verified ? 'border-green-300 bg-green-50' : 'border-red-300 bg-red-50'}`}>
            <div className={`text-xl font-semibold ${report.verified ? 'text-green-900' : 'text-red-900'}`}>
              {report.verified ? 'Verified' : `Issues found (${report.issueCount})`}
            </div>
            <div className="mt-1 text-sm text-gray-700">
              {report.summary.project} · {report.summary.variant} · {report.summary.lines} lines · A1–A3 recomputed {fmtKg(report.summary.totalA1A3)} kg CO₂e
            </div>
          </div>
          <ul className="space-y-2">
            {report.checks.map((c) => (
              <li key={c.id} className="rounded-xl border bg-white p-4">
                <div className="flex items-center gap-2 font-medium text-gray-900">{ICON[c.status]} {c.title} <span className="text-xs uppercase text-gray-500">{c.status}</span></div>
                {c.issues.length > 0 && <ul className="mt-2 list-disc space-y-0.5 pl-6 text-sm text-red-800">{c.issues.map((i, n) => <li key={n}>{i}</li>)}</ul>}
                {c.notes.length > 0 && <ul className="mt-2 list-disc space-y-0.5 pl-6 text-xs text-gray-600">{c.notes.map((i, n) => <li key={n}>{i}</li>)}</ul>}
              </li>
            ))}
          </ul>
          <div className="rounded-xl border bg-white p-4 text-sm">
            {receipt ? (
              receipt.verifyPaid ? (
                <a className="font-medium text-blue-700 underline" href={`/api/receipts/${receipt.id}/report?k=${receipt.k}`}>Download PDF verification report</a>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <span>The full report above is free. A downloadable PDF report is available with a one-time Verification payment.</span>
                  <Button onClick={buyReport}>Buy PDF report</Button>
                </div>
              )
            ) : (
              <span className="text-gray-500">The PDF report is available only for unchanged receipts issued by CarbonArchitect.</span>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
