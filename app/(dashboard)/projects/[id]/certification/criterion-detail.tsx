'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/carbon/ui';
import type { CriterionResult } from '@/lib/certification/types';
import type { CertificationAction } from '@/lib/certification/recommend';
import type { Hotspot } from '@/lib/certification/rules/embodied-carbon';
import { OUTCOME_UI, api, tCo2 } from './shared';

export type EvidenceView = {
  id: number;
  criterionCode: string;
  requirementId: string | null;
  evidenceType: string;
  filename: string | null;
  sizeBytes: number | null;
  sha256: string | null;
  verification: string;
  declaration: string | null;
  extractedValues: Record<string, unknown> | null;
  reviewNote: string | null;
  createdAt: string;
};
export type HistoryView = { id: number; criterionCode: string | null; event: string; detail: Record<string, unknown>; createdAt: string };

type Props = {
  projectId: number;
  result: CriterionResult;
  evidence: EvidenceView[];
  actions: CertificationAction[];
  history: HistoryView[];
  isOwner: boolean;
};

function useMutate() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

export function CriterionDetail({ projectId, result: r, evidence, actions, history, isOwner }: Props) {
  const c = r.criterion;
  const base = `/api/projects/${projectId}/certification`;
  const m = useMutate();
  const patch = (body: Record<string, unknown>) => m.run(() => api(`${base}/criteria/${c.code}`, 'PATCH', body));

  return (
    <div className="space-y-5 border-t bg-gray-50 px-4 py-4 text-sm">
      {m.error && <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-red-800">{m.error}</p>}

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <h4 className="font-medium text-gray-900">What this {c.type} requires</h4>
          <p className="text-gray-700">{c.summary}</p>
          <p className="text-xs text-gray-500">
            Summary in our own words. Official text:{' '}
            {c.sources.map((s, i) => (
              <span key={s.url}>
                {i > 0 && ' · '}
                <a href={s.url} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">{s.label}</a>
              </span>
            ))}{' '}
            (checked {c.lastVerified}).
          </p>
          {c.notes?.map((n) => <p key={n} className="text-xs text-amber-800">Note: {n}</p>)}
          <p className="text-xs text-gray-500">Assessment: <b>{c.automation === 'automated' ? 'automated from project data' : c.automation === 'semi_automated' ? 'semi-automated (project data + documents)' : 'evidence-based (documents and review)'}</b>. Why this status: {r.statusReason}</p>
        </div>
        <div className="space-y-1">
          <h4 className="font-medium text-gray-900">Points</h4>
          {c.type === 'prerequisite' ? (
            <p className="text-gray-700">Mandatory; carries no points. Every prerequisite must be met for certification.</p>
          ) : (
            <table className="text-xs">
              <tbody>
                {[
                  ['Maximum (official)', r.points.max ?? 'not verified'],
                  ['Internally substantiated', r.points.substantiated],
                  ['Potential', r.points.potential],
                  ['Declared by the team (unverified)', r.points.declared],
                  ['Officially awarded', r.points.official],
                ].map(([k, v]) => (
                  <tr key={String(k)}><td className="pr-4 text-gray-600">{k}</td><td className="font-medium tabular-nums">{v}</td></tr>
                ))}
              </tbody>
            </table>
          )}
          <ul className="list-disc pl-5 text-xs text-gray-600">{r.points.explanation.map((e) => <li key={e}>{e}</li>)}</ul>
          {c.pathways.length > 0 && c.type === 'credit' && (
            <div className="pt-2">
              <p className="text-xs font-medium text-gray-700">Options / pathways the project pursues</p>
              {c.pathways.map((p) => {
                const on = r.state.selectedPathways.includes(p.id);
                return (
                  <label key={p.id} className="flex items-start gap-2 text-xs text-gray-700">
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={m.busy}
                      onChange={() => patch({ selectedPathways: on ? r.state.selectedPathways.filter((x) => x !== p.id) : [...r.state.selectedPathways, p.id] })}
                    />
                    <span>
                      {p.name} {p.points !== null && <span className="text-gray-500">(up to {p.points})</span>}
                      {p.exclusiveGroup && <span className="text-gray-400"> · cannot be combined with other options in its group</span>}
                      {p.notes && <span className="block text-gray-500">{p.notes}</span>}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section>
        <h4 className="font-medium text-gray-900">Requirements</h4>
        <ul className="mt-1 space-y-1">
          {r.requirements.map((q) => (
            <li key={q.id} className="rounded border bg-white px-3 py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-gray-900">{q.label}</span>
                <span className={`text-xs ${OUTCOME_UI[q.outcome].cls}`}>{OUTCOME_UI[q.outcome].label}{q.needsExpertReview ? ' · expert confirmation needed' : ''}</span>
              </div>
              <p className="text-xs text-gray-600">{q.detail}</p>
            </li>
          ))}
        </ul>
      </section>

      {c.evaluator === 'embodied_carbon_quantify' && <Mrp2Panel r={r} onSave={patch} busy={m.busy} />}
      {c.evaluator === 'embodied_carbon_reduce' && <Mrc2Panel r={r} />}

      {r.evaluator && (r.evaluator.expertReview.length > 0 || r.evaluator.limitations.length > 0) && (
        <section className="grid gap-3 md:grid-cols-2">
          {r.evaluator.expertReview.length > 0 && (
            <div className="rounded border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
              <b>Needs expert confirmation</b>
              <ul className="mt-1 list-disc pl-4">{r.evaluator.expertReview.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          )}
          {r.evaluator.limitations.length > 0 && (
            <div className="rounded border bg-white p-3 text-xs text-gray-700">
              <b>Method limitations</b>
              <ul className="mt-1 list-disc pl-4">{r.evaluator.limitations.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          )}
        </section>
      )}

      {actions.length > 0 && (
        <section>
          <h4 className="font-medium text-gray-900">How to improve this</h4>
          <ul className="mt-1 space-y-1">
            {actions.map((a) => (
              <li key={a.key} className="rounded border bg-white px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-gray-900">{a.title}</span>
                  <span className="flex gap-2 text-xs">
                    {a.pointsImpact ? <Badge tone="green">up to {a.pointsImpact} pts potential</Badge> : null}
                    {a.humanReview && <Badge tone="blue">needs human review</Badge>}
                  </span>
                </div>
                <p className="text-xs text-gray-600">{a.explanation}</p>
                <p className="text-xs text-gray-500">Benefit: {a.expectedBenefit}{a.requiredEvidence ? ` · Evidence: ${a.requiredEvidence}` : ''}</p>
                {a.link && <Link href={a.link.href} className="text-xs text-blue-700 hover:underline">{a.link.label} →</Link>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <EvidenceSection projectId={projectId} r={r} evidence={evidence} isOwner={isOwner} />

      <section className="grid gap-4 md:grid-cols-2">
        <DeclarationForm r={r} onSave={patch} busy={m.busy} />
        <div className="space-y-3 rounded border bg-white p-3">
          <p className="text-xs font-medium text-gray-700">Applicability and review</p>
          <NotApplicableForm r={r} onSave={patch} busy={m.busy} />
          <label className="flex items-center gap-2 text-xs text-gray-700">
            <input type="checkbox" checked={r.state.expertReviewRequested} disabled={m.busy} onChange={() => patch({ expertReviewRequested: !r.state.expertReviewRequested })} />
            Request review by a qualified LEED professional
          </label>
          {isOwner && <OwnerForm r={r} onSave={patch} busy={m.busy} />}
        </div>
      </section>

      {history.length > 0 && (
        <section>
          <h4 className="font-medium text-gray-900">Evaluation history</h4>
          <ul className="mt-1 max-h-48 space-y-0.5 overflow-auto text-xs text-gray-600">
            {history.map((h) => (
              <li key={h.id}>
                {h.createdAt.slice(0, 16).replace('T', ' ')} · {h.event.replace(/_/g, ' ')}
                {h.event === 'evaluated' && (h.detail.changed as Record<string, { from: string | null; to: string }> | undefined)?.[c.code]
                  ? `: ${((h.detail.changed as Record<string, { from: string | null; to: string }>)[c.code].from ?? 'new').toLowerCase()} → ${(h.detail.changed as Record<string, { from: string | null; to: string }>)[c.code].to.toLowerCase()}`
                  : ''}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Mrp2Panel({ r, onSave, busy }: { r: CriterionResult; onSave: (b: Record<string, unknown>) => void; busy: boolean }) {
  const f = r.evaluator?.facts ?? {};
  const hotspots = (f.hotspots as Hotspot[] | undefined) ?? [];
  const cats = (f.categories as { key: string; label: string; present: boolean; lines: number; counted: number }[] | undefined) ?? [];
  const data = r.state.data as { scopeConfirmed?: boolean; hardscape?: string; scopeNote?: string; strategies?: Record<string, string> };
  const [strategies, setStrategies] = useState<Record<string, string>>(data.strategies ?? {});
  const [note, setNote] = useState(data.scopeNote ?? '');
  return (
    <section className="space-y-3 rounded border bg-white p-3">
      <h4 className="font-medium text-gray-900">Embodied carbon (from the calculation{f.variantName ? ` of “${String(f.variantName)}”` : ''})</h4>
      {typeof f.totalA1a3Kg === 'number' && (
        <p className="text-xs text-gray-700">Counted A1–A3 in scope: <b>{tCo2(f.totalA1a3Kg)}</b> from {String(f.linesCounted)} of {String(f.linesInScope)} lines. Uncounted lines are listed as missing, never as zero.</p>
      )}
      {cats.some((c) => c.present) && (
        <div className="flex flex-wrap gap-1 text-xs">
          {cats.filter((c) => c.present).map((c) => (
            <Badge key={c.key} tone={c.counted === c.lines ? 'green' : 'amber'}>{c.label} {c.counted}/{c.lines}</Badge>
          ))}
        </div>
      )}
      {hotspots.length > 0 && (
        <table className="min-w-full text-xs">
          <thead className="text-left text-gray-500"><tr><th className="py-1">#</th><th>Source</th><th>Materials</th><th className="text-right">Quantity</th><th className="text-right">A1–A3</th><th className="text-right">Share</th><th>EPDs</th></tr></thead>
          <tbody className="divide-y">
            {hotspots.map((h, i) => (
              <tr key={h.key} className="align-top">
                <td className="py-1">{i + 1}</td>
                <td className="font-medium">{h.label}</td>
                <td>{h.materials.join(', ')}</td>
                <td className="text-right tabular-nums">{h.quantities.map((q) => `${q.quantity.toLocaleString('en', { maximumFractionDigits: 1 })} ${q.unit}`).join(' + ')}</td>
                <td className="text-right tabular-nums">{tCo2(h.a1a3Kg)}</td>
                <td className="text-right tabular-nums">{h.sharePct.toFixed(1)}%</td>
                <td>{h.epds.map((e) => (e.sourceUrl ? <a key={e.productName} href={e.sourceUrl} target="_blank" rel="noreferrer" className="block text-blue-700 hover:underline">{e.productName}</a> : <span key={e.productName} className="block">{e.productName}</span>))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1 text-xs">
          <p className="font-medium text-gray-700">Scope</p>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={!!data.scopeConfirmed} disabled={busy} onChange={() => onSave({ data: { scopeConfirmed: !data.scopeConfirmed } })} />
            The model and bill of quantities cover the full structure and enclosure of the LEED project
          </label>
          <label className="block">
            Hardscape and ancillary structures (e.g. parking):{' '}
            <select className="rounded border px-1 py-0.5" value={data.hardscape ?? ''} disabled={busy} onChange={(e) => onSave({ data: { hardscape: e.target.value || undefined } })}>
              <option value="">— choose —</option>
              <option value="none_in_project">none in the project</option>
              <option value="included">included in the quantities</option>
              <option value="not_included">exist but not included yet</option>
            </select>
          </label>
          <textarea className="w-full rounded border p-1" rows={2} placeholder="How the scope was checked (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onSave({ data: { scopeNote: note } })}>Save scope note</Button>
        </div>
        <div className="space-y-1 text-xs">
          <p className="font-medium text-gray-700">Strategies considered for the top three sources</p>
          {hotspots.length === 0 && <p className="text-gray-500">Hotspots appear once materials are calculated.</p>}
          {hotspots.map((h) => (
            <label key={h.key} className="block">
              {h.label}
              <textarea className="w-full rounded border p-1" rows={2} value={strategies[h.key] ?? ''} onChange={(e) => setStrategies({ ...strategies, [h.key]: e.target.value })} placeholder="e.g. lower-clinker cement, recycled content, reduced slab thickness, timber alternative…" />
            </label>
          ))}
          {hotspots.length > 0 && <Button size="sm" variant="outline" disabled={busy} onClick={() => onSave({ data: { strategies } })}>Save strategies</Button>}
        </div>
      </div>
    </section>
  );
}

function Mrc2Panel({ r }: { r: CriterionResult }) {
  const f = r.evaluator?.facts ?? {};
  const c = f.comparison as { baselineKg: number; proposedKg: number; reductionKg: number; reductionPct: number | null; basis: string } | null;
  const bands = (f.wblcaBands as { minReductionPct: number; points: number }[] | undefined) ?? [];
  return (
    <section className="space-y-2 rounded border bg-white p-3 text-xs">
      <h4 className="text-sm font-medium text-gray-900">Baseline vs proposed design</h4>
      {c ? (
        <>
          <p className="text-gray-700">
            {c.basis}: baseline <b>{tCo2(c.baselineKg)}</b> → proposed <b>{tCo2(c.proposedKg)}</b>
            {c.reductionPct !== null && <> = <b>{c.reductionPct.toFixed(1)}% {c.reductionPct >= 0 ? 'lower' : 'higher'}</b></>}.
          </p>
          <p className="text-gray-600">
            Indicative whole-building LCA band: {f.indicativeWblcaPoints != null ? <b>{String(f.indicativeWblcaPoints)} points</b> : 'below the baseline band'} (bands:{' '}
            {bands.map((b) => `${b.minReductionPct === 0 ? 'meet baseline' : `${b.minReductionPct}%`} → ${b.points}`).join(', ')}). <b>Not counted</b>: this comparison is not a compliant whole-building LCA.
          </p>
          {f.meetsPlatinumReduction !== null && (
            <p className={f.meetsPlatinumReduction ? 'text-green-700' : 'text-amber-800'}>
              Platinum requires a {String(f.platinumThresholdPct)}% embodied-carbon reduction: {f.meetsPlatinumReduction ? 'met on this comparison (to be confirmed by a compliant LCA)' : 'not met on this comparison'}.
            </p>
          )}
        </>
      ) : (
        <p className="text-gray-600">Choose a baseline and a design variant at the top of the page to compare them.</p>
      )}
    </section>
  );
}

function EvidenceSection({ projectId, r, evidence, isOwner }: { projectId: number; r: CriterionResult; evidence: EvidenceView[]; isOwner: boolean }) {
  const base = `/api/projects/${projectId}/certification/evidence`;
  const m = useMutate();
  const [requirementId, setRequirementId] = useState(r.requirements.find((q) => q.mode !== 'automated')?.id ?? '');
  const [declaration, setDeclaration] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [type, setType] = useState('document');
  const [extract, setExtract] = useState(false);
  async function submit() {
    const fd = new FormData();
    fd.set('criterionCode', r.criterion.code);
    if (requirementId) fd.set('requirementId', requirementId);
    fd.set('evidenceType', type);
    if (declaration.trim()) fd.set('declaration', declaration.trim());
    if (file) fd.set('file', file);
    if (extract) fd.set('extract', 'true');
    await m.run(async () => {
      await api(base, 'POST', fd);
      setDeclaration('');
      setFile(null);
    });
  }
  return (
    <section className="space-y-2">
      <h4 className="font-medium text-gray-900">Evidence</h4>
      {m.error && <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{m.error}</p>}
      {evidence.length === 0 ? (
        <p className="text-xs text-gray-500">No evidence yet.</p>
      ) : (
        <ul className="space-y-1">
          {evidence.map((e) => (
            <li key={e.id} className="rounded border bg-white px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <b>{e.filename ?? e.evidenceType.replace(/_/g, ' ')}</b>
                  {e.requirementId && <span className="text-gray-500"> · {r.requirements.find((q) => q.id === e.requirementId)?.label ?? e.requirementId}</span>}
                  {e.sha256 && <span className="text-gray-400" title={e.sha256}> · sha256 {e.sha256.slice(0, 10)}…</span>}
                </span>
                <span className="flex items-center gap-2">
                  <Badge tone={e.verification === 'accepted' ? 'green' : e.verification === 'rejected' ? 'red' : 'blue'}>{e.verification.replace('_', ' ')}</Badge>
                  {e.filename && <a href={`${base}/${e.id}`} className="text-blue-700 hover:underline">download</a>}
                  {isOwner && e.verification !== 'accepted' && <button className="text-green-700 hover:underline" disabled={m.busy} onClick={() => m.run(() => api(`${base}/${e.id}`, 'PATCH', { verification: 'accepted' }))}>accept</button>}
                  {isOwner && e.verification !== 'rejected' && <button className="text-red-700 hover:underline" disabled={m.busy} onClick={() => m.run(() => api(`${base}/${e.id}`, 'PATCH', { verification: 'rejected' }))}>reject</button>}
                </span>
              </div>
              {e.declaration && <p className="mt-1 text-gray-700">“{e.declaration}”</p>}
              {e.extractedValues && <ExtractedValues v={e.extractedValues} />}
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-2 rounded border bg-white p-3 text-xs md:grid-cols-2">
        <label className="block">
          Requirement
          <select className="mt-0.5 w-full rounded border px-1 py-1" value={requirementId} onChange={(e) => setRequirementId(e.target.value)}>
            <option value="">(whole criterion)</option>
            {r.requirements.map((q) => <option key={q.id} value={q.id}>{q.label}</option>)}
          </select>
        </label>
        <label className="block">
          Kind
          <select className="mt-0.5 w-full rounded border px-1 py-1" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="document">project document</option>
            <option value="structured_data">structured data / calculation</option>
            {isOwner && <option value="official_decision">official certification decision (GBCI)</option>}
          </select>
        </label>
        <label className="block">
          File (PDF, image, XLSX, DOCX, CSV, TXT; max 15 MB)
          <input type="file" className="mt-0.5 block w-full" accept=".pdf,.png,.jpg,.jpeg,.xlsx,.docx,.csv,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <label className="block">
          Statement (optional with a file)
          <textarea className="mt-0.5 w-full rounded border p-1" rows={2} value={declaration} onChange={(e) => setDeclaration(e.target.value)} />
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={extract} onChange={() => setExtract(!extract)} />
          Extract relevant values from a PDF with AI (stored as unverified)
        </label>
        <div className="text-right">
          <Button size="sm" disabled={m.busy || (!file && !declaration.trim())} onClick={submit}>{m.busy ? 'Saving…' : 'Add evidence'}</Button>
        </div>
        <p className="text-gray-500 md:col-span-2">Submitted evidence is not verified until a team owner reviews it, and an internal review is not a LEED review.</p>
      </div>
    </section>
  );
}

function ExtractedValues({ v }: { v: Record<string, unknown> }) {
  const values = (v.values as { name: string; value: string; unit: string; page: number | null; quote: string }[] | undefined) ?? [];
  return (
    <div className="mt-1 rounded bg-amber-50 p-2 text-amber-900">
      <b>AI-extracted, unverified.</b> {typeof v.summary === 'string' && v.summary} {typeof v.error === 'string' && v.error}
      {values.length > 0 && (
        <ul className="mt-1 list-disc pl-4">
          {values.map((x, i) => <li key={i}>{x.name}: {x.value} {x.unit}{x.page ? ` (p. ${x.page})` : ''} — “{x.quote}”</li>)}
        </ul>
      )}
    </div>
  );
}

function DeclarationForm({ r, onSave, busy }: { r: CriterionResult; onSave: (b: Record<string, unknown>) => void; busy: boolean }) {
  const [points, setPoints] = useState(r.state.declaredPoints?.toString() ?? '');
  const [note, setNote] = useState(r.state.declaredNote ?? '');
  const isCredit = r.criterion.type === 'credit';
  return (
    <div className="space-y-2 rounded border bg-white p-3 text-xs">
      <p className="font-medium text-gray-700">Team declaration (unverified)</p>
      <p className="text-gray-500">A declaration is stored and shown separately. It never counts as verified compliance.</p>
      {isCredit && (
        <label className="block">
          Points the team expects (0–{r.criterion.maxPoints ?? '?'})
          <input type="number" min={0} max={r.criterion.maxPoints ?? 0} className="ml-2 w-20 rounded border px-1 py-0.5" value={points} onChange={(e) => setPoints(e.target.value)} />
        </label>
      )}
      <textarea className="w-full rounded border p-1" rows={2} placeholder="What the team believes is met, and on what basis" value={note} onChange={(e) => setNote(e.target.value)} />
      <Button size="sm" variant="outline" disabled={busy} onClick={() => onSave({ ...(isCredit ? { declaredPoints: points === '' ? null : Number(points) } : {}), declaredNote: note || null })}>Save declaration</Button>
    </div>
  );
}

function NotApplicableForm({ r, onSave, busy }: { r: CriterionResult; onSave: (b: Record<string, unknown>) => void; busy: boolean }) {
  const [reason, setReason] = useState(r.state.notApplicableReason ?? '');
  return r.state.notApplicable ? (
    <p className="text-xs text-gray-700">
      Marked not applicable: “{r.state.notApplicableReason}”.{' '}
      <button className="text-blue-700 hover:underline" disabled={busy} onClick={() => onSave({ notApplicable: false })}>Undo</button>
    </p>
  ) : (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <input className="min-w-0 flex-1 rounded border px-1 py-0.5" placeholder="Why it does not apply (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
      <Button size="sm" variant="outline" disabled={busy || !reason.trim()} onClick={() => onSave({ notApplicable: true, notApplicableReason: reason })}>Mark not applicable</Button>
    </div>
  );
}

function OwnerForm({ r, onSave, busy }: { r: CriterionResult; onSave: (b: Record<string, unknown>) => void; busy: boolean }) {
  const [ref, setRef] = useState(r.state.officialReference ?? '');
  const [pts, setPts] = useState(r.state.officialPoints?.toString() ?? '');
  const isCredit = r.criterion.type === 'credit';
  return (
    <div className="space-y-2 border-t pt-2 text-xs">
      <p className="font-medium text-gray-700">Owner: review outcome</p>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={r.state.markedNotMet} disabled={busy} onChange={() => onSave({ markedNotMet: !r.state.markedNotMet })} />
        Record that this requirement is not met
      </label>
      <p className="text-gray-500">Official result (only with the official decision uploaded as evidence):</p>
      <div className="flex flex-wrap items-center gap-2">
        <input className="min-w-0 flex-1 rounded border px-1 py-0.5" placeholder="Decision reference" value={ref} onChange={(e) => setRef(e.target.value)} />
        {isCredit && <input type="number" min={0} max={r.criterion.maxPoints ?? 0} className="w-16 rounded border px-1 py-0.5" placeholder="pts" value={pts} onChange={(e) => setPts(e.target.value)} />}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onSave({ officialReference: ref || null, ...(isCredit ? { officialPoints: pts === '' ? null : Number(pts) } : {}) })}>Save</Button>
      </div>
    </div>
  );
}
