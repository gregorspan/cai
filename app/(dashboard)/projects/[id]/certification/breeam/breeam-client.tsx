'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Badge, Banner, StatTile, Td, Th } from '@/components/carbon/ui';
import { cn } from '@/lib/utils';
import type { BreeamOverview } from '@/lib/certification/breeam/evaluate';
import type { BreeamStatus, IssueEvaluation, SourceDef } from '@/lib/certification/breeam/types';
import { DESIGN_STAGES, FIT_OUT_TYPES, TARGET_RATINGS } from '@/lib/certification/breeam/types';
import { api } from '../shared';
import { IssueDetail, type BreeamEvidenceView, type LinkableView } from './breeam-issue';

export type BreeamProps = {
  projectId: number;
  isOwner: boolean;
  allStages: boolean;
  settings: { designVariantId: number | null; baselineVariantId: number | null; isDemo: boolean };
  variants: { id: number; name: string }[];
  overview: BreeamOverview;
  evidence: BreeamEvidenceView[];
  linkable: LinkableView[];
  history: { id: number; criterionCode: string | null; event: string; detail: Record<string, unknown>; createdAt: string }[];
  sources: SourceDef[];
};

export const BREEAM_STATUS_UI: Record<BreeamStatus, { label: string; tone: 'gray' | 'green' | 'amber' | 'red' | 'blue'; help: string }> = {
  NOT_ASSESSED: { label: 'Not assessed', tone: 'gray', help: 'Nothing entered or checked yet.' },
  NOT_APPLICABLE: { label: 'Not applicable', tone: 'gray', help: 'Marked as not applicable, with a reason.' },
  MISSING_DATA: { label: 'Needs data', tone: 'amber', help: 'Required data or evidence is missing.' },
  PARTIAL_DATA: { label: 'Partial', tone: 'amber', help: 'Some data or evidence exists; some is missing.' },
  EVIDENCE_SUBMITTED: { label: 'Evidence submitted', tone: 'blue', help: 'Evidence uploaded, not yet reviewed.' },
  REVIEW_REQUIRED: { label: 'Needs expert review', tone: 'blue', help: 'Data is in place; a qualified person has to confirm it.' },
  ADVISORY_CHECK_PASSED: { label: 'Evidence available', tone: 'green', help: 'All advisory data checks pass. This is not a credit.' },
  ADVISORY_CHECK_FAILED: { label: 'Advisory check failed', tone: 'red', help: 'An advisory check failed.' },
  RULE_NOT_VERIFIED: { label: 'Reference rule not verified for v7.1', tone: 'gray', help: 'The v7.1 rule behind this issue has not been verified, so no credit is determined.' },
  ASSESSED_BY_QUALIFIED_REVIEWER: { label: 'Reviewed by named reviewer', tone: 'blue', help: 'Evidence accepted and a qualified reviewer is named. Still not an official BREEAM award.' },
};

export function BStatus({ s }: { s: BreeamStatus }) {
  const u = BREEAM_STATUS_UI[s];
  return <Badge tone={u.tone} title={u.help}>{u.label}</Badge>;
}

export const RATING_LABEL: Record<string, string> = { PASS: 'Pass', GOOD: 'Good', VERY_GOOD: 'Very Good', EXCELLENT: 'Excellent', OUTSTANDING: 'Outstanding' };

export function StartBreeam({ projectId }: { projectId: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="space-y-3 rounded-xl border bg-white p-5 text-sm">
      {error && <Banner tone="red">{error}</Banner>}
      <h2 className="font-medium text-gray-900">BREEAM International New Construction v7.1 — Materials</h2>
      <p className="max-w-3xl text-gray-600">
        Checks which of the five Materials issues (Mat 01–Mat 05) your project data and evidence already support, what is missing and what to do next. This is a research-supported readiness preview, not an official BREEAM assessment: no credits are awarded and no rating is forecast.
      </p>
      <Button
        size="sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await api(`/api/projects/${projectId}/certification/breeam`, 'POST', {});
            router.refresh();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? 'Starting…' : 'Start BREEAM Materials readiness'}
      </Button>
    </section>
  );
}

type Tab = 'overview' | 'mat01' | 'mat02' | 'mat03' | 'mat04' | 'mat05' | 'actions' | 'whatif' | 'sources' | 'history';

export function BreeamDashboard(p: BreeamProps) {
  const o = p.overview;
  const [tab, setTab] = useState<Tab>('overview');
  const tabs: [Tab, string][] = [
    ['overview', 'Overview'],
    ...o.issues.map((i) => [i.issue.key as Tab, i.issueCode] as [Tab, string]),
    ['actions', 'Action roadmap'],
    ['whatif', 'What-if'],
    ['sources', 'Sources & rules'],
    ['history', 'History'],
  ];
  const current = o.issues.find((i) => i.issue.key === tab);
  return (
    <div className="space-y-6">
      <Banner tone="amber">
        <b>Research-supported readiness preview.</b> Not an official BREEAM assessment or verified v7.1 credit award. Reference values come from v7.0 documents (2024 official pre-release, 2025 third-party text) and are shown for orientation only.
      </Banner>
      <ContextForm p={p} />
      <nav className="flex flex-wrap gap-1 border-b" aria-label="BREEAM Materials sections">
        {tabs.map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)} aria-current={tab === key ? 'page' : undefined} className={cn('-mb-px border-b-2 px-3 py-2 text-sm', tab === key ? 'border-gray-900 font-medium text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-800')}>
            {label}
          </button>
        ))}
      </nav>
      {tab === 'overview' && <Overview p={p} onOpen={(k) => setTab(k as Tab)} />}
      {current && <IssueDetail key={current.issueCode} projectId={p.projectId} isOwner={p.isOwner} allStages={p.allStages} researchMode={o.context.researchMode} stage={o.context.stage} ev={current} evidence={p.evidence.filter((e) => e.criterionCode === current.issueCode)} linkable={p.linkable} />}
      {tab === 'actions' && <Roadmap issues={o.issues} onOpen={(k) => setTab(k as Tab)} />}
      {tab === 'whatif' && <WhatIf p={p} />}
      {tab === 'sources' && <Sources p={p} />}
      {tab === 'history' && <History history={p.history} />}
      <p className="text-xs text-gray-500">{o.disclaimer} Catalog {o.catalogVersion}.</p>
    </div>
  );
}

function ContextForm({ p }: { p: BreeamProps }) {
  const router = useRouter();
  const c = p.overview.context;
  const [f, setF] = useState({
    country: c.country ?? '',
    buildingType: c.buildingType ?? '',
    fitOut: c.fitOut ?? '',
    assessmentType: c.assessmentType ?? '',
    stage: c.stage ?? '',
    giaM2: c.giaM2 != null ? String(c.giaM2) : '',
    giaSource: c.giaSource ?? '',
    specificationDate: c.specificationDate ?? '',
    researchMode: c.researchMode,
    targetRating: p.overview.targetRating ?? '',
    designVariantId: p.settings.designVariantId ? String(p.settings.designVariantId) : '',
    baselineVariantId: p.settings.baselineVariantId ? String(p.settings.baselineVariantId) : '',
    isDemo: p.settings.isDemo,
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'red' | 'green'; text: string } | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value });
  const nn = (s: string) => (s.trim() ? s.trim() : null);
  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const gia = f.giaM2.trim() ? Number(f.giaM2) : null;
      if (gia !== null && !(gia > 0)) throw new Error('GIA must be a positive number of m².');
      await api(`/api/projects/${p.projectId}/certification/breeam`, 'PATCH', {
        targetRating: f.targetRating || null,
        designVariantId: f.designVariantId ? Number(f.designVariantId) : null,
        baselineVariantId: f.baselineVariantId ? Number(f.baselineVariantId) : null,
        isDemo: f.isDemo,
        context: {
          country: nn(f.country),
          buildingType: nn(f.buildingType),
          fitOut: f.fitOut || null,
          assessmentType: nn(f.assessmentType),
          stage: f.stage || null,
          giaM2: gia,
          giaSource: nn(f.giaSource),
          specificationDate: f.specificationDate || null,
          researchMode: f.researchMode,
        },
      });
      setMsg({ tone: 'green', text: 'Saved and re-evaluated.' });
      router.refresh();
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }
  const lbl = 'text-xs text-gray-600';
  const inp = 'mt-0.5 block w-full rounded border px-2 py-1 text-sm';
  return (
    <section className="rounded-xl border bg-white p-4 text-sm" aria-label="Project BREEAM context">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className={lbl}>Country<input className={inp} value={f.country} onChange={set('country')} placeholder="e.g. Slovenia" /></label>
        <label className={lbl}>Building type<input className={inp} value={f.buildingType} onChange={set('buildingType')} placeholder="e.g. office" /></label>
        <label className={lbl}>
          Fit-out
          <select className={inp} value={f.fitOut} onChange={set('fitOut')}>
            <option value="">—</option>
            {FIT_OUT_TYPES.map((x) => <option key={x} value={x}>{x.replace(/_/g, ' ').toLowerCase()}</option>)}
          </select>
        </label>
        <label className={lbl}>Assessment type<input className={inp} value={f.assessmentType} onChange={set('assessmentType')} placeholder="e.g. new construction" /></label>
        <label className={lbl}>
          Project stage
          <select className={inp} value={f.stage} onChange={set('stage')}>
            <option value="">—</option>
            {DESIGN_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </label>
        <label className={lbl}>GIA (m²)<input className={inp} inputMode="decimal" value={f.giaM2} onChange={set('giaM2')} placeholder="gross internal area" /></label>
        <label className={lbl}>GIA source<input className={inp} value={f.giaSource} onChange={set('giaSource')} placeholder="e.g. area schedule rev C" /></label>
        <label className={lbl}>Specification date<input type="date" className={inp} value={f.specificationDate} onChange={set('specificationDate')} /></label>
        <label className={lbl}>
          Design variant (assessed)
          <select className={inp} value={f.designVariantId} onChange={set('designVariantId')}>
            <option value="">—</option>
            {p.variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
        <label className={lbl}>
          Comparison variant (Mat 05)
          <select className={inp} value={f.baselineVariantId} onChange={set('baselineVariantId')}>
            <option value="">—</option>
            {p.variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
        <label className={lbl}>
          Target rating (aspiration only)
          <select className={inp} value={f.targetRating} onChange={set('targetRating')}>
            <option value="">—</option>
            {TARGET_RATINGS.map((t) => <option key={t} value={t}>{RATING_LABEL[t]}</option>)}
          </select>
        </label>
        <div className="flex flex-col justify-end gap-1 text-xs text-gray-600">
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.isDemo} onChange={set('isDemo')} /> Demo / synthetic data</label>
          <label className="flex items-center gap-2" title="Shows the Mat 02 v7.0 research calculator (unverified). Never feeds credits or ratings.">
            <input type="checkbox" checked={f.researchMode} onChange={set('researchMode')} /> Research mode (Mat 02 v7.0 calculator)
          </label>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button size="sm" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save context'}</Button>
        {msg && <span className={msg.tone === 'red' ? 'text-red-700' : 'text-green-700'} role="status">{msg.text}</span>}
        <div className="ml-auto flex gap-2 text-xs">
          <a href={`/api/projects/${p.projectId}/certification/breeam/report?format=xlsx`} className="rounded-full border px-3 py-1 text-gray-700 hover:bg-gray-50">Readiness report XLSX</a>
          <a href={`/api/projects/${p.projectId}/certification/breeam/report?format=json`} className="rounded-full border px-3 py-1 text-gray-700 hover:bg-gray-50">JSON</a>
        </div>
      </div>
      {p.variants.length === 0 && <p className="mt-2 text-xs text-gray-500">No calculated variant yet: Mat 01, Mat 02 and Mat 05 need one.</p>}
      {!p.allStages && <p className="mt-2 text-xs text-gray-500">Your plan shows A1–A3 only, so Mat 01 lists the other modules as missing.</p>}
    </section>
  );
}

function Overview({ p, onOpen }: { p: BreeamProps; onOpen: (key: string) => void }) {
  const o = p.overview;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Evidence items ready" value={String(o.totals.ready)} hint="Accepted by the team. Not an assessor decision." />
        <StatTile label="Evidence items missing" value={String(o.totals.missing)} />
        <StatTile label="Needing review" value={String(o.totals.needsReview)} />
        <StatTile label="Official BREEAM credits" value="—" hint="Not computed: no v7.1 rule is verified. Issue scores are never summed into a Materials or BREEAM score." />
      </div>
      {o.targetStatement.length > 0 && (
        <div className="rounded-xl border bg-white p-4 text-sm">
          <ul className="list-disc space-y-0.5 pl-5 text-gray-700">{o.targetStatement.map((s) => <li key={s}>{s}</li>)}</ul>
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {o.issues.map((i) => <IssueCard key={i.issueCode} i={i} onOpen={() => onOpen(i.issue.key)} />)}
      </div>
      <div className="rounded-xl border bg-white p-4 text-sm text-gray-700">
        <h2 className="font-medium text-gray-900">Three separate questions</h2>
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          <li><b>Data completeness</b>: do we have the numbers and documents?</li>
          <li><b>Evidence sufficiency</b>: are they linked, dated, reliable and reviewed?</li>
          <li><b>Rule determination</b>: is the criterion checked against verified scheme rules? Here: not yet, for any issue.</li>
        </ul>
        <p className="mt-1 text-xs text-gray-500">100% data completeness does not mean an issue is achieved.</p>
      </div>
    </div>
  );
}

function IssueCard({ i, onOpen }: { i: IssueEvaluation; onOpen: () => void }) {
  const top = i.actions[0];
  return (
    <button onClick={onOpen} className="flex flex-col gap-2 rounded-xl border bg-white p-4 text-left text-sm hover:border-gray-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium text-gray-900"><span className="font-mono text-xs text-gray-500">{i.issueCode}</span> {i.issue.name}</span>
        <span className="text-xs text-gray-400">{i.issue.priority}</span>
      </div>
      <p className="text-xs text-gray-600">{i.issue.aim}</p>
      <div className="flex flex-wrap gap-1 text-xs">
        <span className="text-gray-500">Data</span> <BStatus s={i.dataReadiness} />
        <span className="ml-2 text-gray-500">Evidence</span> <BStatus s={i.evidenceReadiness} />
      </div>
      <BStatus s={i.ruleStatus} />
      <p className="text-xs text-gray-600">
        Evidence: {i.evidenceCounts.ready} ready · {i.evidenceCounts.missing} missing · {i.evidenceCounts.needsReview} to review · {i.evidenceCounts.notApplicable} n/a
      </p>
      {top && <p className="text-xs text-gray-800">Next: {top.title}</p>}
    </button>
  );
}

function Roadmap({ issues, onOpen }: { issues: IssueEvaluation[]; onOpen: (key: string) => void }) {
  const [issue, setIssue] = useState('');
  const [impact, setImpact] = useState('');
  const [owner, setOwner] = useState('');
  const all = issues.flatMap((i) => i.actions.map((a) => ({ ...a, key2: i.issue.key })));
  const rows = all.filter((a) => (!issue || a.issueCode === issue) && (!impact || a.impact === impact) && (!owner || a.owner === owner)).sort((a, b) => a.priority - b.priority);
  const owners = [...new Set(all.map((a) => a.owner))];
  const impacts = [...new Set(all.map((a) => a.impact))];
  const sel = 'rounded border px-2 py-1 text-sm';
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap gap-2 text-xs text-gray-600">
        <label>Issue <select className={sel} value={issue} onChange={(e) => setIssue(e.target.value)}><option value="">all</option>{issues.map((i) => <option key={i.issueCode}>{i.issueCode}</option>)}</select></label>
        <label>Impact <select className={sel} value={impact} onChange={(e) => setImpact(e.target.value)}><option value="">all</option>{impacts.map((x) => <option key={x}>{x}</option>)}</select></label>
        <label>Responsible <select className={sel} value={owner} onChange={(e) => setOwner(e.target.value)}><option value="">all</option>{owners.map((x) => <option key={x}>{x}</option>)}</select></label>
      </div>
      {!rows.length ? (
        <p className="text-sm text-gray-500">No open actions for this filter.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="min-w-full divide-y text-sm">
            <thead><tr><Th>P</Th><Th>Issue</Th><Th>Action</Th><Th>Impact</Th><Th>Responsible</Th><Th>Basis</Th></tr></thead>
            <tbody className="divide-y">
              {rows.map((a) => (
                <tr key={a.key}>
                  <Td>{a.priority}</Td>
                  <Td><button className="font-mono text-xs hover:underline" onClick={() => onOpen(a.key2)}>{a.issueCode}</button></Td>
                  <Td><p className="font-medium text-gray-900">{a.title}</p><p className="text-xs text-gray-600">{a.detail}</p>{a.link && <a className="text-xs text-blue-700 hover:underline" href={a.link.href}>{a.link.label} →</a>}</Td>
                  <Td className="text-xs">{a.impact.replace(/_/g, ' ').toLowerCase()}</Td>
                  <Td className="text-xs">{a.owner}</Td>
                  <Td className="text-xs">{a.basis === 'verified_v7_1' ? 'verified v7.1 rule' : a.basis === 'research_reference' ? 'research reference (unverified)' : 'good practice'}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

type WhatIfResult = { overview: BreeamOverview; baseline: { variantName: string } | null; changes: { issueCode: string; before: BreeamStatus; after: BreeamStatus; changes: string[] }[] };

function WhatIf({ p }: { p: BreeamProps }) {
  const [vid, setVid] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<WhatIfResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const others = useMemo(() => p.variants.filter((v) => v.id !== p.settings.designVariantId), [p.variants, p.settings.designVariantId]);
  async function run() {
    setBusy(true);
    setError(null);
    try {
      setRes(await api<WhatIfResult>(`/api/projects/${p.projectId}/certification/breeam?variant=${vid}`, 'GET'));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const t = (o: BreeamOverview) => o.issues.find((i) => i.issueCode === 'Mat 01')?.facts.totals as { a1a3Kg: number; aToCKg: number } | undefined;
  return (
    <section className="space-y-3 text-sm">
      <p className="text-gray-600">Evaluate another variant as the design without changing the stored assessment, EPD links or the baseline. Results are not credit achievements.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-gray-600">Scenario variant
          <select className="mt-0.5 block rounded border px-2 py-1 text-sm" value={vid} onChange={(e) => setVid(e.target.value)}>
            <option value="">—</option>
            {others.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
        <Button size="sm" disabled={!vid || busy} onClick={run}>{busy ? 'Evaluating…' : 'Evaluate'}</Button>
      </div>
      {error && <Banner tone="red">{error}</Banner>}
      {!others.length && <p className="text-xs text-gray-500">Add another calculated variant to compare.</p>}
      {res && (
        <div className="space-y-2 rounded-xl border bg-white p-4">
          {(() => {
            const a = t(p.overview);
            const b = t(res.overview);
            return a && b ? (
              <p>A1–A3: {(a.a1a3Kg / 1000).toFixed(1)} → {(b.a1a3Kg / 1000).toFixed(1)} t CO₂e · declared A–C: {(a.aToCKg / 1000).toFixed(1)} → {(b.aToCKg / 1000).toFixed(1)} t CO₂e. Compare only if both variants have the same function, scope and modules.</p>
            ) : null;
          })()}
          {!res.changes.length ? <p className="text-gray-600">No Materials issue changes with this scenario.</p> : (
            <ul className="space-y-2">
              {res.changes.map((c) => (
                <li key={c.issueCode}>
                  <p><b>{c.issueCode}</b>: <BStatus s={c.before} /> → <BStatus s={c.after} /></p>
                  <ul className="list-disc pl-5 text-xs text-gray-600">{c.changes.slice(0, 8).map((x) => <li key={x}>{x}</li>)}</ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function Sources({ p }: { p: BreeamProps }) {
  return (
    <section className="space-y-3 text-sm">
      <div className="overflow-x-auto rounded-xl border bg-white">
        <table className="min-w-full divide-y">
          <thead><tr><Th>Id</Th><Th>Source</Th><Th>Version / date</Th><Th>Status</Th><Th>Reviewed</Th><Th>Use in the app</Th></tr></thead>
          <tbody className="divide-y">
            {p.sources.map((s) => (
              <tr key={s.id}>
                <Td className="font-mono text-xs">{s.id}</Td>
                <Td>{s.url ? <a href={s.url} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">{s.title}</a> : s.title}<p className="text-xs text-gray-500">{s.publisher}</p></Td>
                <Td className="text-xs">{s.version}<br />{s.date}</Td>
                <Td><Badge tone={s.status === 'CURRENT_OFFICIAL_GUIDANCE' ? 'green' : s.status === 'THIRD_PARTY_UNVERIFIED' ? 'red' : 'gray'}>{s.status.replace(/_/g, ' ').toLowerCase()}</Badge></Td>
                <Td className="text-xs">{s.reviewed.replace('_', ' ')}</Td>
                <Td className="text-xs text-gray-700">{s.use}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="rounded-xl border bg-white p-4 text-xs text-gray-700">
        <p><b>Rule states.</b> Nothing in this catalog is <i>verified for v7.1</i>. Values from the 2024 pre-release are <i>official pre-release reference</i>; values found only in the third-party 2025 text are <i>third-party unverified</i>; values that disagree between sources are <i>unverified or conflicting</i>. None of them can award a credit.</p>
        <p className="mt-1"><b>Weighted score.</b> {'reasons' in p.overview.weightedScore ? p.overview.weightedScore.reasons.join(' ') : ''}</p>
        <p className="mt-1">See <code>docs/certification/breeam/BREEAM_SOURCE_RECONCILIATION.md</code> for the comparison and how to upgrade a rule once the v7.1 manual is available.</p>
      </div>
    </section>
  );
}

function History({ history }: { history: BreeamProps['history'] }) {
  if (!history.length) return <p className="text-sm text-gray-500">No history yet.</p>;
  return (
    <ol className="space-y-1 text-sm">
      {history.map((h) => (
        <li key={h.id} className="rounded border bg-white px-3 py-2">
          <span className="text-xs text-gray-500">{new Date(h.createdAt).toLocaleString('en-GB')}</span> <b>{h.event.replace(/_/g, ' ')}</b>
          {h.criterionCode && <span className="ml-1 font-mono text-xs">{h.criterionCode}</span>}
          {h.event === 'evaluated' && h.detail.changed ? (
            <span className="ml-2 text-xs text-gray-600">
              {Object.entries(h.detail.changed as Record<string, { from: string | null; to: string }>).map(([k, v]) => `${k}: ${v.from ?? '—'} → ${v.to}`).join(' · ')}
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
