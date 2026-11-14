'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/carbon/ui';
import { fmtKg } from '@/lib/format';
import type { Assessment, Issue } from '@/lib/completeness/detect';
import type { Priority } from '@/lib/completeness/config';

const PRIORITY_TONE: Record<Priority, 'red' | 'amber' | 'gray'> = { high: 'red', medium: 'amber', low: 'gray' };
const PRIORITY_HELP: Record<Priority, string> = {
  high: 'Could substantially change the total or the comparison with other variants. Unknown impacts on structure land here too.',
  medium: 'A meaningful but smaller possible effect, or an impact that cannot be estimated.',
  low: 'A small, estimated effect on the assessment.',
};

function affected(i: Issue): string {
  if (i.scope.kind === 'line') return `Row ${i.scope.rowIndex}${i.scope.layerIndex ? `, layer ${i.scope.layerIndex}` : ''} · ${i.scope.material}${i.scope.elementType ? ` (${i.scope.elementType})` : ''}`;
  if (i.scope.kind === 'element') return `${i.scope.ifcType} · ${i.scope.label} · ${i.scope.globalId}`;
  return 'Whole building';
}

function ImpactText({ i }: { i: Issue }) {
  if (i.impact.kind === 'unknown') return <span className="font-medium text-red-800">Impact unknown: {i.impact.reason}. Not treated as small.</span>;
  return (
    <span title={`${i.impact.basis}\nReference: ${i.impact.reference}`}>
      {i.counted ? 'Counted value could range' : 'Not counted; plausible contribution'} {fmtKg(i.impact.lowKg)} to {fmtKg(i.impact.highKg)} kg CO₂e (A1–A3)
      <span className="text-gray-500"> · {i.impact.basis}</span>
    </span>
  );
}

function SupplyForm({ issue, onDone }: { issue: Issue; onDone: () => void }) {
  const field = issue.advice.supply;
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (issue.scope.kind !== 'line' || issue.scope.layerIndex || (field !== 'thickness' && field !== 'density' && field !== 'quantity')) return null;
  const lineItemId = issue.scope.lineItemId;
  const fields = field === 'thickness' ? issue.missingFields.filter((f) => f === 'thickness' || f === 'density') : [field];
  const key = fields[0];
  const label = key === 'thickness' ? 'Thickness (m)' : key === 'density' ? 'Density (kg/m³)' : 'Quantity';
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(value.replace(',', '.'));
    if (!Number.isFinite(n) || n <= 0) return setError('Enter a positive number.');
    setBusy(true);
    setError(null);
    const body = key === 'thickness' ? { thickness_m: n } : key === 'density' ? { density_kg_m3: n } : { quantity: n };
    const res = await fetch(`/api/line-items/${lineItemId}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(out.error ?? 'Failed');
    setValue('');
    onDone();
  }
  return (
    <form onSubmit={submit} className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <label className="text-gray-600">{label}</label>
      <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" className="w-28 rounded border px-2 py-1" placeholder="from your source" />
      <button disabled={busy} className="rounded-full bg-gray-900 px-3 py-1 font-medium text-white disabled:opacity-50">{busy ? 'Recalculating…' : 'Save and recalculate'}</button>
      {fields.length > 1 && <span className="text-gray-500">Density is also missing; add it after the thickness.</span>}
      {error && <span className="text-red-700">{error}</span>}
    </form>
  );
}

function IssueRow({ issue, materialsHref, readOnly, onDone }: { issue: Issue; materialsHref: string; readOnly: boolean; onDone: () => void }) {
  const a = issue.advice;
  // Jump straight to the affected row on the Materials tab when the issue is about one line.
  const href = issue.scope.kind === 'line' ? `${materialsHref}#line-${issue.scope.lineItemId}` : materialsHref;
  const fix = a.supply === 'layers' ? 'Split into layers' : a.supply === 'epd' ? 'Choose an EPD' : a.supply === 'confirm_match' ? 'Review match' : null;
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="text-sm font-medium text-gray-900">{affected(issue)}</span>
          <span className="ml-2 text-xs text-gray-500">missing: {a.missing}</span>
          <div className="mt-0.5 text-xs text-gray-700">{issue.detail}. <ImpactText i={issue} /></div>
        </div>
        {!readOnly && fix && (
          <Link href={href} className="shrink-0 rounded-full border px-3 py-1 text-xs font-medium text-gray-800 hover:bg-gray-50">{fix} →</Link>
        )}
      </div>
      <details className="mt-1 text-xs text-gray-700">
        <summary className="cursor-pointer text-gray-500">Why it matters and where to get it</summary>
        <dl className="mt-1 grid gap-x-3 gap-y-0.5 sm:grid-cols-[8rem_1fr]">
          <dt className="text-gray-500">Why needed</dt><dd>{a.why}</dd>
          <dt className="text-gray-500">Effect on GWP</dt><dd>{a.effect}</dd>
          <dt className="text-gray-500">Where to get it</dt><dd>{a.where}</dd>
          <dt className="text-gray-500">Priority</dt><dd>{issue.priorityReason}</dd>
          {issue.impact.kind === 'range' && (<><dt className="text-gray-500">Reference</dt><dd>{issue.impact.reference}</dd></>)}
        </dl>
      </details>
      {!readOnly && a.supply === 'source_file' && <div className="mt-1 text-xs text-gray-500">Fix this in the source file and upload a new version.</div>}
      {a.supply === 'long_term' && <div className="mt-1 text-xs text-gray-500">Supplied in the long-term assessment.</div>}
      {!readOnly && <SupplyForm issue={issue} onDone={onDone} />}
    </li>
  );
}

type Explanation = { summary: string; next_steps: { issue_id: string; text: string }[] };

export function CompletenessIssues({ assessment, variantId, materialsHref, readOnly }: { assessment: Assessment; variantId: number; materialsHref: string; readOnly: boolean }) {
  const router = useRouter();
  const [explaining, setExplaining] = useState(false);
  const [explanation, setExplanation] = useState<Explanation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<Record<Priority, boolean>>({ high: true, medium: false, low: false });

  async function explain() {
    setExplaining(true);
    setError(null);
    const res = await fetch(`/api/variants/${variantId}/completeness/explain`, { method: 'POST' });
    const out = await res.json().catch(() => ({}));
    setExplaining(false);
    if (!res.ok) return setError(out.error ?? 'The explanation failed.');
    setExplanation(out);
  }

  const byId = new Map(assessment.issues.map((i) => [i.id, i]));
  const groups: Priority[] = ['high', 'medium', 'low'];

  return (
    <div className="space-y-4">
      {!readOnly && assessment.issues.length > 0 && (
        <section className="rounded-xl border bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-medium text-gray-900">Not sure where to start?</h2>
              <p className="text-xs text-gray-500" title="Gemini explains the issues and suggests next steps. It does not supply values: an answer containing numbers that are not in the data is discarded.">Get a plain-language summary and the next steps, in order.</p>
            </div>
            <button onClick={explain} disabled={explaining} className="rounded-full border px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-50">{explaining ? 'Explaining…' : 'Explain the gaps'}</button>
          </div>
          {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
          {explanation && (
            <div className="mt-3 space-y-2 text-sm text-gray-800">
              <p>{explanation.summary}</p>
              {explanation.next_steps.length > 0 && (
                <ol className="list-decimal space-y-1 pl-5">
                  {explanation.next_steps.map((s) => {
                    const i = byId.get(s.issue_id);
                    return <li key={s.issue_id}>{s.text}{i && <span className="text-xs text-gray-500"> ({affected(i)})</span>}</li>;
                  })}
                </ol>
              )}
            </div>
          )}
        </section>
      )}

      {groups.map((p) => {
        const list = assessment.issues.filter((i) => i.priority === p);
        if (!list.length) return null;
        const collapsed = !shown[p];
        return (
          <section key={p} className="rounded-xl border bg-white p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-medium text-gray-900">
                <Badge tone={PRIORITY_TONE[p]}>{p === 'high' ? 'Important' : p === 'medium' ? 'Medium' : 'Minor'}</Badge> <span className="ml-1">{list.length} issue{list.length === 1 ? '' : 's'}</span>
              </h2>
              <button onClick={() => setShown((x) => ({ ...x, [p]: !x[p] }))} className="text-xs text-blue-700 hover:underline">{collapsed ? 'Show' : 'Hide'}</button>
            </div>
            <p className="text-xs text-gray-500">{PRIORITY_HELP[p]}</p>
            {!collapsed && (
              <ul className="mt-1 divide-y">
                {list.map((i) => <IssueRow key={i.id} issue={i} materialsHref={materialsHref} readOnly={readOnly} onDone={() => router.refresh()} />)}
              </ul>
            )}
          </section>
        );
      })}
      {assessment.issues.length === 0 && <p className="rounded-xl border bg-white p-6 text-sm text-gray-600">No missing or inconsistent data was detected.</p>}
    </div>
  );
}
