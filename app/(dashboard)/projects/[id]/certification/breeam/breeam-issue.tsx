'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Badge, Banner, Td, Th } from '@/components/carbon/ui';
import { cn } from '@/lib/utils';
import type { DesignStage, IssueEvaluation } from '@/lib/certification/breeam/types';
import { api } from '../shared';
import { BStatus } from './breeam-client';
import { Mat01Panel, Mat02Panel, Mat03Panel, Mat04Panel, Mat05Panel } from './breeam-panels';

export type BreeamEvidenceView = {
  id: number;
  criterionCode: string;
  requirementId: string | null;
  evidenceType: string;
  filename: string | null;
  sizeBytes: number | null;
  sha256: string | null;
  declaration: string | null;
  verification: 'submitted' | 'accepted' | 'rejected' | 'needs_review';
  reviewNote: string | null;
  linkedFrom: { assessmentId: number; evidenceId: number; criterionCode: string } | null;
  createdAt: string;
};
export type LinkableView = { id: number; criterionCode: string; filename: string | null; schemeId: string };

const OUTCOME: Record<string, { label: string; cls: string }> = {
  available: { label: '✓ available', cls: 'text-green-700' },
  partial: { label: '◐ partial', cls: 'text-amber-700' },
  missing: { label: '• missing', cls: 'text-amber-700' },
  review: { label: '… needs review', cls: 'text-blue-700' },
  failed: { label: '✗ failed', cls: 'text-red-700' },
  not_applicable: { label: '– n/a', cls: 'text-gray-500' },
};

export type PanelProps = { projectId: number; ev: IssueEvaluation; save: (data: Record<string, unknown>) => Promise<void>; busy: boolean; researchMode: boolean; stage: DesignStage | null; allStages: boolean };

export function IssueDetail(props: { projectId: number; isOwner: boolean; allStages: boolean; researchMode: boolean; stage: DesignStage | null; ev: IssueEvaluation; evidence: BreeamEvidenceView[]; linkable: LinkableView[] }) {
  const { ev, projectId } = props;
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'red' | 'green'; text: string } | null>(null);
  const url = `/api/projects/${projectId}/certification/breeam/issues/${ev.issue.key}`;
  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    setMsg(null);
    try {
      await api(url, 'PATCH', body);
      setMsg({ tone: 'green', text: 'Saved and re-evaluated.' });
      router.refresh();
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }
  const save = (data: Record<string, unknown>) => patch({ data });
  const Panel = { 'Mat 01': Mat01Panel, 'Mat 02': Mat02Panel, 'Mat 03': Mat03Panel, 'Mat 04': Mat04Panel, 'Mat 05': Mat05Panel }[ev.issueCode as 'Mat 01'];
  const dataChecks = ev.checks.filter((c) => c.dimension === 'data');
  const evChecks = ev.checks.filter((c) => c.dimension === 'evidence');
  return (
    <section className="space-y-4 text-sm">
      <div className="rounded-xl border bg-white p-4">
        <h2 className="text-lg font-semibold text-gray-900"><span className="font-mono text-sm text-gray-500">{ev.issueCode}</span> {ev.issue.name}</h2>
        <p className="mt-1 text-gray-700">{ev.issue.aim}</p>
        <p className="mt-1 text-xs text-gray-600"><b>What the app does:</b> {ev.issue.appSupport}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-gray-500">Data completeness</span> <BStatus s={ev.dataReadiness} />
          <span className="ml-2 text-gray-500">Evidence sufficiency</span> <BStatus s={ev.evidenceReadiness} />
          <span className="ml-2 text-gray-500">Rule determination</span> <BStatus s={ev.ruleStatus} />
        </div>
        <p className="mt-1 text-xs text-gray-500">Official credit award: none. A completed checklist or accepted evidence is not a BREEAM credit.</p>
      </div>
      {msg && <Banner tone={msg.tone}>{msg.text}</Banner>}
      {ev.notApplicable ? (
        <Banner tone="blue">Marked not applicable. Clear this below to assess the issue.</Banner>
      ) : (
        <>
          <ChecksTable title="Project data checks" checks={dataChecks} />
          {ev.missingInputs.length > 0 && <p className="text-xs text-gray-600">Missing inputs: {ev.missingInputs.map((m) => <code key={m} className="mr-1 rounded bg-gray-100 px-1">{m}</code>)}</p>}
          {Panel && <Panel projectId={projectId} ev={ev} save={save} busy={busy} researchMode={props.researchMode} stage={props.stage} allStages={props.allStages} />}
          <ChecksTable title="Evidence" checks={evChecks} />
          <EvidencePanel {...props} />
          {ev.actions.length > 0 && (
            <div className="rounded-xl border bg-white p-4">
              <h3 className="font-medium text-gray-900">Next actions</h3>
              <ol className="mt-1 list-decimal space-y-1 pl-5">
                {ev.actions.map((a) => (
                  <li key={a.key}>
                    <b>{a.title}</b> <span className="text-xs text-gray-500">({a.owner}; {a.impact.replace(/_/g, ' ').toLowerCase()}; {a.basis === 'research_reference' ? 'research reference' : a.basis.replace(/_/g, ' ')})</span>
                    <p className="text-xs text-gray-600">{a.detail}</p>
                    {a.link && <a className="text-xs text-blue-700 hover:underline" href={a.link.href}>{a.link.label} →</a>}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </>
      )}
      <ApplicabilityForm ev={ev} busy={busy} patch={patch} />
      <ReferenceBox ev={ev} />
    </section>
  );
}

function ChecksTable({ title, checks }: { title: string; checks: IssueEvaluation['checks'] }) {
  if (!checks.length) return null;
  return (
    <div className="overflow-x-auto rounded-xl border bg-white">
      <table className="min-w-full divide-y">
        <thead><tr><Th>{title}</Th><Th>Result</Th><Th>Detail</Th></tr></thead>
        <tbody className="divide-y">
          {checks.map((c) => (
            <tr key={c.id}>
              <Td className="font-medium text-gray-900">{c.label}</Td>
              <Td className={cn('whitespace-nowrap text-xs', OUTCOME[c.outcome].cls)}>{OUTCOME[c.outcome].label}</Td>
              <Td className="text-xs text-gray-700">{c.detail}</Td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EvidencePanel(props: { projectId: number; isOwner: boolean; ev: IssueEvaluation; evidence: BreeamEvidenceView[]; linkable: LinkableView[] }) {
  const { ev, projectId } = props;
  const router = useRouter();
  const base = `/api/projects/${projectId}/certification/breeam/evidence`;
  const slots = (ev.facts.evidenceSlots as { id: string; label: string; state: string }[]) ?? [];
  const [slotId, setSlotId] = useState(slots[0]?.id ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [declaration, setDeclaration] = useState('');
  const [linkId, setLinkId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(kind: 'upload' | 'link') {
    setBusy(true);
    setError(null);
    try {
      if (kind === 'link') await api(base, 'POST', { issueCode: ev.issueCode, slotId: slotId || null, linkEvidenceId: Number(linkId) });
      else {
        const fd = new FormData();
        fd.set('issueCode', ev.issueCode);
        if (slotId) fd.set('slotId', slotId);
        if (file) fd.set('file', file);
        if (declaration.trim()) fd.set('declaration', declaration.trim());
        await api(base, 'POST', fd);
      }
      setFile(null);
      setDeclaration('');
      setLinkId('');
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function review(id: number, verification: string) {
    setError(null);
    try {
      await api(`${base}/${id}`, 'PATCH', { verification });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const linkable = props.linkable.filter((l) => !props.evidence.some((e) => e.linkedFrom?.evidenceId === l.id));
  return (
    <div className="space-y-3 rounded-xl border bg-white p-4">
      <h3 className="font-medium text-gray-900">Evidence files</h3>
      {error && <Banner tone="red">{error}</Banner>}
      {props.evidence.length === 0 ? <p className="text-xs text-gray-500">Nothing uploaded for this issue.</p> : (
        <ul className="divide-y text-sm">
          {props.evidence.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-2 py-1.5">
              <Badge tone={e.verification === 'accepted' ? 'green' : e.verification === 'rejected' ? 'red' : 'blue'}>{e.verification.replace('_', ' ')}</Badge>
              <span className="text-xs text-gray-500">{slots.find((s) => s.id === e.requirementId)?.label ?? 'general'}</span>
              {e.filename ? <a className="text-blue-700 hover:underline" href={`${base}/${e.id}`}>{e.filename}</a> : <span className="italic text-gray-700">declaration</span>}
              {e.linkedFrom && <Badge tone="gray" title="Same file as LEED evidence; this assessment keeps its own review state.">shared with {e.linkedFrom.criterionCode}</Badge>}
              {e.declaration && <span className="text-xs text-gray-600">“{e.declaration.slice(0, 140)}”</span>}
              {e.sha256 && <span className="font-mono text-[10px] text-gray-400" title={e.sha256}>sha256 {e.sha256.slice(0, 10)}…</span>}
              {props.isOwner && e.verification !== 'accepted' && <button className="ml-auto text-xs text-green-700 hover:underline" onClick={() => review(e.id, 'accepted')}>accept</button>}
              {props.isOwner && e.verification !== 'rejected' && <button className={cn('text-xs text-red-700 hover:underline', e.verification === 'accepted' && 'ml-auto')} onClick={() => review(e.id, 'rejected')}>reject</button>}
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-2 border-t pt-3 md:grid-cols-[1fr_1fr_auto]">
        <label className="text-xs text-gray-600">
          For
          <select className="mt-0.5 block w-full rounded border px-2 py-1 text-sm" value={slotId} onChange={(e) => setSlotId(e.target.value)}>
            {slots.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            <option value="">general</option>
          </select>
        </label>
        <label className="text-xs text-gray-600">
          File (PDF, image, XLSX, DOCX, CSV)
          <input type="file" className="mt-0.5 block w-full text-sm" accept=".pdf,.png,.jpg,.jpeg,.xlsx,.docx,.csv,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <div className="flex items-end"><Button size="sm" disabled={busy || (!file && !declaration.trim())} onClick={() => submit('upload')}>{busy ? 'Saving…' : 'Add'}</Button></div>
        <label className="text-xs text-gray-600 md:col-span-3">
          Note or declaration (a declaration alone is not verified evidence)
          <textarea className="mt-0.5 block w-full rounded border px-2 py-1 text-sm" rows={2} maxLength={4000} value={declaration} onChange={(e) => setDeclaration(e.target.value)} />
        </label>
      </div>
      {linkable.length > 0 && (
        <div className="flex flex-wrap items-end gap-2 border-t pt-3">
          <label className="text-xs text-gray-600">
            Reuse a file from the LEED assessment (no re-upload; separate review)
            <select className="mt-0.5 block rounded border px-2 py-1 text-sm" value={linkId} onChange={(e) => setLinkId(e.target.value)}>
              <option value="">—</option>
              {linkable.map((l) => <option key={l.id} value={l.id}>{l.criterionCode}: {l.filename}</option>)}
            </select>
          </label>
          <Button size="sm" variant="outline" disabled={busy || !linkId} onClick={() => submit('link')}>Link</Button>
        </div>
      )}
      {!props.isOwner && <p className="text-xs text-gray-500">Only team owners can accept or reject evidence.</p>}
    </div>
  );
}

function ApplicabilityForm({ ev, busy, patch }: { ev: IssueEvaluation; busy: boolean; patch: (b: Record<string, unknown>) => Promise<void> }) {
  const [reason, setReason] = useState('');
  return (
    <details className="rounded-xl border bg-white p-4">
      <summary className="cursor-pointer font-medium text-gray-900">Applicability and review</summary>
      <div className="mt-2 space-y-2">
        {ev.notApplicable ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => patch({ notApplicable: false, notApplicableReason: null })}>Mark as applicable again</Button>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex-1 text-xs text-gray-600">Why does this issue not apply? (building type, fit-out, assessor decision)
              <input className="mt-0.5 block w-full rounded border px-2 py-1 text-sm" value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} />
            </label>
            <Button size="sm" variant="outline" disabled={busy || !reason.trim()} onClick={() => patch({ notApplicable: true, notApplicableReason: reason.trim() })}>Mark not applicable</Button>
          </div>
        )}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => patch({ expertReviewRequested: true })}>Request expert review</Button>
        <QualifiedReviewer ev={ev} busy={busy} patch={patch} />
      </div>
    </details>
  );
}

function QualifiedReviewer({ ev, busy, patch }: { ev: IssueEvaluation; busy: boolean; patch: (b: Record<string, unknown>) => Promise<void> }) {
  const [name, setName] = useState('');
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="flex-1 text-xs text-gray-600">Qualified reviewer (name, role) — recorded only; not an official BREEAM award
        <input className="mt-0.5 block w-full rounded border px-2 py-1 text-sm" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} placeholder="e.g. J. Novak, licensed BREEAM assessor" />
      </label>
      <Button size="sm" variant="outline" disabled={busy || !name.trim()} onClick={() => patch({ data: { qualifiedReviewer: name.trim() } })}>Record reviewer</Button>
      <span className="sr-only">{ev.issueCode}</span>
    </div>
  );
}

function ReferenceBox({ ev }: { ev: IssueEvaluation }) {
  return (
    <details className="rounded-xl border border-dashed bg-gray-50 p-4 text-xs text-gray-700">
      <summary className="cursor-pointer font-medium text-gray-800">Sources, rule status and historical reference values</summary>
      <p className="mt-2 text-gray-600">Informational v7 reference values with their source. They are not v7.1 credits, are not earned, and are never added up.</p>
      <table className="mt-2 min-w-full divide-y">
        <thead><tr><Th>Reference</Th><Th>Value</Th><Th>Source</Th><Th>Status</Th><Th>Pages</Th></tr></thead>
        <tbody className="divide-y">
          {ev.issue.reference.map((r) => (
            <tr key={r.key}>
              <Td>{r.label}</Td>
              <Td>{String(r.value)}</Td>
              <Td>{r.provenance.sourceUrl ? <a className="text-blue-700 hover:underline" href={r.provenance.sourceUrl} target="_blank" rel="noreferrer">{r.provenance.sourceId}</a> : r.provenance.sourceId}</Td>
              <Td>{r.provenance.sourceStatus.replace(/_/g, ' ').toLowerCase()}</Td>
              <Td>{r.provenance.printPages ?? '—'}</Td>
            </tr>
          ))}
        </tbody>
      </table>
      <h4 className="mt-3 font-medium text-gray-800">Guardrails</h4>
      <ul className="list-disc pl-5">{ev.issue.guardrails.map((g) => <li key={g}>{g}</li>)}</ul>
      <h4 className="mt-3 font-medium text-gray-800">Issue sources</h4>
      <ul className="list-disc pl-5">
        {ev.sources.map((s) => <li key={`${s.kind}${s.printedPages}`}>{s.kind}{s.printedPages ? `, pp. ${s.printedPages}` : ''} — {s.status.replace(/_/g, ' ').toLowerCase()}</li>)}
      </ul>
    </details>
  );
}
