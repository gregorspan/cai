'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Badge, Banner, Details, StatTile, Td, Th } from '@/components/carbon/ui';
import { cn } from '@/lib/utils';
import type { ReadinessAssessment, ScenarioImpact } from '@/lib/certification/assessment';
import type { CertificationAction } from '@/lib/certification/recommend';
import type { AssessmentStatus, CertificationSystem, CriterionResult } from '@/lib/certification/types';
import { CriterionDetail, type EvidenceView, type HistoryView } from './criterion-detail';
import { STATUS_UI, StatusBadge, api, tCo2 } from './shared';

export type DashboardProps = {
  projectId: number;
  projectName: string;
  isOwner: boolean;
  allStages: boolean;
  settings: {
    targetLevel: string | null;
    designVariantId: number | null;
    baselineVariantId: number | null;
    isDemo: boolean;
    catalogVersion: string;
    storedCatalogVersion: string;
  };
  variants: { id: number; name: string }[];
  assessment: ReadinessAssessment;
  actionStates: Record<string, string>;
  evidence: EvidenceView[];
  history: HistoryView[];
};

export function StartAssessment({ projectId, systems }: { projectId: number; systems: CertificationSystem[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function start(schemeId: string) {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/projects/${projectId}/certification`, 'POST', { schemeId });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-3">
      {error && <Banner tone="red">{error}</Banner>}
      <div className="grid gap-3 md:grid-cols-3">
        {systems.map((s) => (
          <div key={s.key} className={cn('rounded-xl border bg-white p-4', !s.available && 'opacity-70')}>
            <h2 className="font-medium text-gray-900">{s.name}</h2>
            {s.schemes.map((sc) => (
              <div key={sc.id} className="mt-2 text-sm">
                <p className="text-gray-700">{sc.name}</p>
                {sc.available ? (
                  <Button size="sm" className="mt-2" disabled={busy} onClick={() => start(sc.id)}>{busy ? 'Starting…' : 'Start readiness assessment'}</Button>
                ) : (
                  <p className="mt-1 text-xs text-gray-500">{s.unavailableReason}</p>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

const TABS = [
  ['scorecard', 'Scorecard'],
  ['prerequisites', 'Prerequisites'],
  ['missing', 'Missing evidence'],
  ['actions', 'Action roadmap'],
  ['carbon', 'Embodied carbon & what-if'],
  ['ask', 'Ask'],
  ['history', 'History'],
] as const;
type Tab = (typeof TABS)[number][0];

export function CertificationDashboard(p: DashboardProps) {
  const router = useRouter();
  const a = p.assessment;
  const [tab, setTab] = useState<Tab>('scorecard');
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = `/api/projects/${p.projectId}/certification`;

  async function saveSettings(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      await api(base, 'PATCH', body);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const openCriterion = (code: string) => {
    setTab('scorecard');
    setOpen(code);
    setTimeout(() => document.getElementById(`criterion-${code}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const f = a.forecast;
  const prereqs = a.results.filter((r) => r.criterion.type === 'prerequisite');
  const openPrereqs = f.unresolvedPrerequisites.length;

  return (
    <div className="space-y-6">
      {error && <Banner tone="red">{error}</Banner>}

      {/* Settings */}
      <section id="scenarios" className="flex flex-wrap items-end gap-4 rounded-xl border bg-white p-4 text-sm">
        <div>
          <p className="text-xs text-gray-500">Certification system</p>
          <p className="font-medium text-gray-900">{a.scheme.name}</p>
          <p className="text-xs text-gray-500">catalog {a.scheme.catalogVersion}</p>
        </div>
        <label className="text-xs text-gray-600">
          Desired level
          <select className="mt-0.5 block rounded border px-2 py-1 text-sm" value={p.settings.targetLevel ?? ''} disabled={busy} onChange={(e) => saveSettings({ targetLevel: e.target.value || null })}>
            <option value="">— none —</option>
            {a.scheme.levels.map((l) => <option key={l.key} value={l.key}>{l.name} ({l.minPoints}{l.maxPoints ? `–${l.maxPoints}` : '+'})</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-600">
          Design variant (assessed)
          <select className="mt-0.5 block rounded border px-2 py-1 text-sm" value={p.settings.designVariantId ?? ''} disabled={busy} onChange={(e) => saveSettings({ designVariantId: e.target.value ? Number(e.target.value) : null })}>
            <option value="">— none —</option>
            {p.variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-600">
          Baseline variant (MRc2)
          <select className="mt-0.5 block rounded border px-2 py-1 text-sm" value={p.settings.baselineVariantId ?? ''} disabled={busy} onChange={(e) => saveSettings({ baselineVariantId: e.target.value ? Number(e.target.value) : null })}>
            <option value="">— none —</option>
            {p.variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-xs text-gray-600">
          <input type="checkbox" checked={p.settings.isDemo} disabled={busy} onChange={() => saveSettings({ isDemo: !p.settings.isDemo })} />
          Demo / test data
        </label>
        <div className="ml-auto flex gap-2 text-xs">
          <a href={`${base}/report?format=xlsx`} className="rounded-full border px-3 py-1 text-gray-700 hover:bg-gray-50">Readiness report XLSX</a>
          <a href={`${base}/report?format=pdf`} className="rounded-full border px-3 py-1 text-gray-700 hover:bg-gray-50">PDF</a>
        </div>
      </section>
      {p.variants.length === 0 && <Banner tone="blue">No calculated variant yet. Add a variant on the project page so the embodied-carbon criteria can be assessed from project data.</Banner>}
      {!p.allStages && <Banner tone="blue">Free plan: embodied carbon is assessed on A1–A3 only (which is what MRp2 asks for). MRc2 comparisons use A1–A3 too.</Banner>}

      {/* Overview */}
      <section className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile label="Internally substantiated points" value={String(a.totals.substantiated)} unit={`of ${a.scheme.totalPoints}`} hint="Backed by project evidence and an automated check. Not awarded points." />
          <StatTile label="Additional potential points" value={String(a.totals.potential)} hint="Could be achieved, subject to evidence and validation. Pathways that cannot be combined count once." />
          <StatTile label="Declared by the team" value={String(a.totals.declared)} hint="Claimed by users, not verified." />
          <StatTile label="Officially awarded" value={String(a.totals.official)} hint="Only from an official decision uploaded as evidence." />
        </div>
        <Details summary="Points by state against the level thresholds">
          <PointsByState a={a} />
        </Details>
        <div className="grid gap-3 lg:grid-cols-3">
          <div className="rounded-xl border bg-white p-4 text-sm lg:col-span-2">
            <h2 className="font-medium text-gray-900">Forecast{f.target ? `: ${f.target.name}` : ''}</h2>
            {!f.target && <p className="text-gray-600">Choose a desired level to see the gap.</p>}
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-gray-700">{f.statements.map((s) => <li key={s}>{s}</li>)}</ul>
            {f.levelRequirements.length > 0 && (
              <div className="mt-2 text-xs text-gray-700">
                <b>{f.target?.name} also requires:</b>
                <ul className="list-disc pl-5">{f.levelRequirements.map((q) => <li key={q.id}>{q.text}</li>)}</ul>
              </div>
            )}
          </div>
          <div className="space-y-1 rounded-xl border bg-white p-4 text-sm">
            <p><b className={openPrereqs ? 'text-red-700' : 'text-green-700'}>{openPrereqs}</b> of {prereqs.length} prerequisites unresolved</p>
            <p><b>{a.dataCompletenessPct.toFixed(0)}%</b> of criteria have data or evidence</p>
            <p><b>{f.outstandingEvidence}</b> evidence items outstanding</p>
            <p className="text-xs text-gray-500">MPRs ({a.scheme.mprs.length}) are eligibility conditions and are not assessed automatically; see References in the report.</p>
          </div>
        </div>
        <TopActions actions={a.actions.filter((x) => (p.actionStates[x.key] ?? 'open') === 'open').slice(0, 5)} onOpen={openCriterion} />
      </section>

      <nav className="flex flex-wrap gap-1 border-b">
        {TABS.map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)} className={cn('-mb-px border-b-2 px-3 py-2 text-sm', tab === key ? 'border-gray-900 font-medium text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-800')}>
            {label}
            {key === 'prerequisites' && openPrereqs > 0 && <span className="ml-1 text-red-700">({openPrereqs})</span>}
          </button>
        ))}
      </nav>

      {tab === 'scorecard' && <Scorecard p={p} open={open} setOpen={setOpen} />}
      {tab === 'prerequisites' && <PrerequisiteList results={prereqs} mprs={a.scheme.mprs} onOpen={openCriterion} />}
      {tab === 'missing' && <MissingEvidence results={a.results} onOpen={openCriterion} />}
      {tab === 'actions' && <ActionRoadmap p={p} onOpen={openCriterion} />}
      {tab === 'carbon' && <CarbonPanel p={p} onOpen={openCriterion} />}
      {tab === 'ask' && <AskPanel projectId={p.projectId} onOpen={openCriterion} />}
      {tab === 'history' && <HistoryList history={p.history} />}

      <p className="text-xs text-gray-500">{a.scheme.disclaimer}</p>
    </div>
  );
}

/** One bar per point state against the level thresholds, so the states are never merged into one number. */
function PointsByState({ a }: { a: ReadinessAssessment }) {
  const max = a.scheme.totalPoints ?? 110;
  const rows = [
    { label: 'Substantiated', value: a.totals.substantiated, cls: 'bg-green-600' },
    { label: 'Substantiated + potential (best case)', value: a.totals.substantiated + a.totals.potential, cls: 'bg-green-200' },
    { label: 'Declared (unverified)', value: a.totals.declared, cls: 'bg-amber-400' },
    { label: 'Officially awarded', value: a.totals.official, cls: 'bg-blue-600' },
  ];
  return (
    <div className="rounded-xl border bg-white p-4">
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.label} className="grid grid-cols-[14rem_1fr_3rem] items-center gap-3 text-xs">
            <span className="text-gray-600">{r.label}</span>
            <div className="relative h-3 rounded bg-gray-100">
              <div className={cn('h-3 rounded', r.cls)} style={{ width: `${Math.min(100, (r.value / max) * 100)}%` }} />
              {a.scheme.levels.map((l) => (
                <div key={l.key} className="absolute top-[-3px] h-[18px] w-px bg-gray-500" style={{ left: `${(l.minPoints / max) * 100}%` }} title={`${l.name} ${l.minPoints}`} />
              ))}
            </div>
            <span className="text-right tabular-nums">{r.value}</span>
          </div>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-[14rem_1fr_3rem] gap-3 text-[10px] text-gray-500">
        <span />
        <div className="relative h-3">
          {a.scheme.levels.map((l) => <span key={l.key} className="absolute -translate-x-1/2" style={{ left: `${(l.minPoints / max) * 100}%` }}>{l.name} {l.minPoints}</span>)}
        </div>
        <span />
      </div>
    </div>
  );
}

function TopActions({ actions, onOpen }: { actions: CertificationAction[]; onOpen: (code: string) => void }) {
  if (!actions.length) return null;
  return (
    <div className="rounded-xl border bg-white p-4">
      <h2 className="font-medium text-gray-900">Highest-impact next actions</h2>
      <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm">
        {actions.map((x) => (
          <li key={x.key}>
            <button className="text-left text-gray-900 hover:underline" onClick={() => onOpen(x.criterionCode)}>
              <span className="font-mono text-xs text-gray-500">{x.criterionCode}</span> {x.title}
            </button>
            {x.pointsImpact ? <span className="ml-2 text-xs text-green-700">up to {x.pointsImpact} pts</span> : x.criterionCode && x.priority === 1 ? <span className="ml-2 text-xs text-red-700">prerequisite</span> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

type Filters = { category: string; type: string; status: string; evidence: string; automation: string; potential: boolean };

function Scorecard({ p, open, setOpen }: { p: DashboardProps; open: string | null; setOpen: (c: string | null) => void }) {
  const a = p.assessment;
  const [fl, setFl] = useState<Filters>({ category: '', type: '', status: '', evidence: '', automation: '', potential: false });
  const shown = useMemo(
    () =>
      a.results.filter(
        (r) =>
          (!fl.category || r.criterion.categoryCode === fl.category) &&
          (!fl.type || r.criterion.type === fl.type) &&
          (!fl.status || r.status === fl.status) &&
          (!fl.automation || r.criterion.automation === fl.automation) &&
          (!fl.potential || r.points.potential > 0) &&
          (!fl.evidence || (fl.evidence === 'complete' ? r.evidenceCompleteness.provided >= r.evidenceCompleteness.required : r.evidenceCompleteness.provided < r.evidenceCompleteness.required))
      ),
    [a.results, fl]
  );
  // With a filter on, show matches expanded; otherwise categories start collapsed to a one-line summary.
  const filtered = shown.length < a.results.length;
  const unresolved = new Set(a.forecast.unresolvedPrerequisites.map((x) => x.code));
  const sel = (key: keyof Filters, label: string, options: [string, string][]) => (
    <label className="text-xs text-gray-600">
      {label}
      <select className="ml-1 rounded border px-1 py-0.5" value={String(fl[key])} onChange={(e) => setFl({ ...fl, [key]: e.target.value })}>
        <option value="">all</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-white px-4 py-2">
        {sel('category', 'Category', a.scheme.categories.map((c) => [c.code, c.name]))}
        {sel('type', 'Type', [['prerequisite', 'prerequisites'], ['credit', 'credits']])}
        {sel('status', 'Status', (Object.keys(STATUS_UI) as AssessmentStatus[]).map((s) => [s, STATUS_UI[s].label]))}
        {sel('evidence', 'Evidence', [['complete', 'complete'], ['incomplete', 'incomplete']])}
        {sel('automation', 'Assessment', [['automated', 'automated'], ['semi_automated', 'semi-automated'], ['manual', 'evidence-based']])}
        <label className="flex items-center gap-1 text-xs text-gray-600"><input type="checkbox" checked={fl.potential} onChange={() => setFl({ ...fl, potential: !fl.potential })} /> potential improvement only</label>
        <span className="ml-auto text-xs text-gray-500">{shown.length} of {a.results.length} criteria</span>
      </div>
      {a.scheme.categories.map((cat) => {
        const rows = shown.filter((r) => r.criterion.categoryCode === cat.code);
        if (!rows.length) return null;
        const c = a.totals.byCategory.find((x) => x.code === cat.code);
        return (
          <details key={cat.code} open={filtered || rows.some((r) => r.criterion.code === open)} className="group overflow-x-auto rounded-xl border bg-white">
            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-gray-50 [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2">
                <span className="text-gray-400 transition-transform group-open:rotate-90" aria-hidden>›</span>
                <span className="font-medium text-gray-900">{cat.name}</span>
                <span className="text-xs text-gray-500">{rows.length} criteria</span>
                {rows.some((r) => unresolved.has(r.criterion.code)) && <span className="text-xs text-red-700">open prerequisites</span>}
              </span>
              <span className="text-xs tabular-nums text-gray-500">{c?.substantiated ?? 0} substantiated · {c?.potential ?? 0} potential of {cat.maxPoints ?? '?'} pts</span>
            </summary>
            <table className="mt-2 min-w-full divide-y">
              <thead className="bg-gray-50"><tr><Th>Code</Th><Th>Criterion</Th><Th className="text-right">Max</Th><Th>Status</Th><Th className="text-right">Subst.</Th><Th className="text-right">Potential</Th><Th className="text-right">Declared</Th><Th>Missing</Th></tr></thead>
              <tbody className="divide-y">
                {rows.map((r) => (
                  <Row key={r.criterion.code} r={r} p={p} open={open === r.criterion.code} toggle={() => setOpen(open === r.criterion.code ? null : r.criterion.code)} />
                ))}
              </tbody>
            </table>
          </details>
        );
      })}
    </section>
  );
}

function Row({ r, p, open, toggle }: { r: CriterionResult; p: DashboardProps; open: boolean; toggle: () => void }) {
  const c = r.criterion;
  const missing = r.missing.length;
  return (
    <>
      <tr id={`criterion-${c.code}`} className={cn('cursor-pointer hover:bg-gray-50', open && 'bg-gray-50')} onClick={toggle}>
        <Td className="font-mono text-xs">{c.code}</Td>
        <Td>
          <span className="font-medium text-gray-900">{c.name}</span>
          {c.type === 'prerequisite' && <Badge tone="red">required</Badge>}
          {c.automation !== 'manual' && <span className="ml-1"><Badge tone="green">{c.automation === 'automated' ? 'auto' : 'semi-auto'}</Badge></span>}
        </Td>
        <Td className="text-right tabular-nums">{c.type === 'prerequisite' ? '–' : (c.maxPoints ?? '?')}</Td>
        <Td><StatusBadge status={r.status} /></Td>
        <Td className="text-right tabular-nums">{c.type === 'credit' ? r.points.substantiated : '–'}</Td>
        <Td className="text-right tabular-nums">{c.type === 'credit' ? r.points.potential : '–'}</Td>
        <Td className="text-right tabular-nums">{c.type === 'credit' ? r.points.declared : '–'}</Td>
        <Td className="text-xs">{missing ? <span className="text-amber-700">{missing} item{missing === 1 ? '' : 's'}</span> : <span className="text-gray-400">–</span>}</Td>
      </tr>
      {open && (
        <tr>
          <td colSpan={8} className="p-0">
            <CriterionDetail
              projectId={p.projectId}
              result={r}
              evidence={p.evidence.filter((e) => e.criterionCode === c.code)}
              actions={p.assessment.actions.filter((x) => x.criterionCode === c.code)}
              history={p.history.filter((h) => h.criterionCode === c.code || (h.event === 'evaluated' && !!(h.detail.changed as Record<string, unknown> | undefined)?.[c.code]))}
              isOwner={p.isOwner}
            />
          </td>
        </tr>
      )}
    </>
  );
}

function PrerequisiteList({ results, mprs, onOpen }: { results: CriterionResult[]; mprs: ReadinessAssessment['scheme']['mprs']; onOpen: (c: string) => void }) {
  return (
    <section className="space-y-3">
      <div className="overflow-x-auto rounded-xl border bg-white">
        <table className="min-w-full divide-y">
          <thead className="bg-gray-50"><tr><Th>Code</Th><Th>Prerequisite</Th><Th>Status</Th><Th>What is needed next</Th></tr></thead>
          <tbody className="divide-y">
            {results.map((r) => (
              <tr key={r.criterion.code} className="cursor-pointer hover:bg-gray-50" onClick={() => onOpen(r.criterion.code)}>
                <Td className="font-mono text-xs">{r.criterion.code}</Td>
                <Td className="font-medium">{r.criterion.name}</Td>
                <Td><StatusBadge status={r.status} /></Td>
                <Td className="text-xs text-gray-600">{r.missing[0] ?? r.statusReason}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="rounded-xl border bg-white p-4 text-sm">
        <h3 className="font-medium text-gray-900">Minimum Program Requirements (eligibility)</h3>
        <p className="text-xs text-gray-500">Every project must meet these to be eligible at all. They are listed for review and are not assessed automatically.</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-gray-700">{mprs.map((m) => <li key={m.id}><b>{m.name}.</b> {m.summary}</li>)}</ul>
      </div>
    </section>
  );
}

function MissingEvidence({ results, onOpen }: { results: CriterionResult[]; onOpen: (c: string) => void }) {
  const items = results.flatMap((r) => r.requirements.filter((q) => q.outcome === 'missing' || q.outcome === 'fail').map((q) => ({ r, q })));
  const prereqFirst = [...items].sort((x, y) => (x.r.criterion.type === y.r.criterion.type ? 0 : x.r.criterion.type === 'prerequisite' ? -1 : 1));
  return (
    <section className="overflow-x-auto rounded-xl border bg-white">
      <p className="px-4 pt-3 text-xs text-gray-500">Every unresolved requirement, prerequisites first. Open a criterion to upload evidence, enter data, change its review status or re-run the checks (any change re-runs them).</p>
      <table className="mt-2 min-w-full divide-y">
        <thead className="bg-gray-50"><tr><Th>Criterion</Th><Th>Requirement</Th><Th>Outcome</Th><Th>Detail</Th><Th /></tr></thead>
        <tbody className="divide-y">
          {prereqFirst.map(({ r, q }) => (
            <tr key={`${r.criterion.code}:${q.id}`}>
              <Td className="text-xs"><span className="font-mono">{r.criterion.code}</span> {r.criterion.type === 'prerequisite' && <Badge tone="red">required</Badge>}</Td>
              <Td>{q.label}</Td>
              <Td className={q.outcome === 'fail' ? 'text-red-700' : 'text-amber-700'}>{q.outcome}</Td>
              <Td className="text-xs text-gray-600">{q.detail}</Td>
              <Td><button className="text-xs text-blue-700 hover:underline" onClick={() => onOpen(r.criterion.code)}>Open</button></Td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function ActionRoadmap({ p, onOpen }: { p: DashboardProps; onOpen: (c: string) => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  async function set(key: string, status: string) {
    setBusy(key);
    try {
      await api(`/api/projects/${p.projectId}/certification/actions`, 'PATCH', { key, status });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }
  return (
    <section className="space-y-2">
      <p className="text-xs text-gray-500">Actions are derived from each criterion&apos;s unresolved requirements. Marking an action done records your progress; it does not mark the requirement as met (the checks decide that).</p>
      {p.assessment.actions.map((x) => {
        const state = p.actionStates[x.key] ?? 'open';
        return (
          <div key={x.key} className={cn('rounded-xl border bg-white p-3 text-sm', state !== 'open' && 'opacity-60')}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button className="text-left font-medium text-gray-900 hover:underline" onClick={() => onOpen(x.criterionCode)}>
                <span className="font-mono text-xs text-gray-500">{x.criterionCode}</span> {x.title}
              </button>
              <span className="flex flex-wrap items-center gap-2 text-xs">
                {x.priority === 1 && <Badge tone="red">prerequisite</Badge>}
                {x.pointsImpact ? <Badge tone="green">up to {x.pointsImpact} pts potential</Badge> : null}
                {x.humanReview && <Badge tone="blue">human review</Badge>}
                <Badge>{state}</Badge>
                {state === 'open' ? (
                  <>
                    <button disabled={busy === x.key} className="text-green-700 hover:underline" onClick={() => set(x.key, 'done')}>done</button>
                    <button disabled={busy === x.key} className="text-gray-500 hover:underline" onClick={() => set(x.key, 'dismissed')}>dismiss</button>
                  </>
                ) : (
                  <button disabled={busy === x.key} className="text-blue-700 hover:underline" onClick={() => set(x.key, 'open')}>reopen</button>
                )}
              </span>
            </div>
            <p className="text-xs text-gray-600">{x.explanation}</p>
            <p className="text-xs text-gray-500">
              Inputs: {x.requiredInputs.join(', ')} · Benefit: {x.expectedBenefit}
              {x.requiredEvidence ? ` · Evidence: ${x.requiredEvidence}` : ''}
              {x.source && <> · <a href={x.source.url} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">official source</a></>}
            </p>
            {x.link && <Link href={x.link.href} className="text-xs text-blue-700 hover:underline">{x.link.label} →</Link>}
          </div>
        );
      })}
    </section>
  );
}

function CarbonPanel({ p, onOpen }: { p: DashboardProps; onOpen: (c: string) => void }) {
  const [variantId, setVariantId] = useState<string>('');
  const [impact, setImpact] = useState<ScenarioImpact | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mrp2 = p.assessment.results.find((r) => r.criterion.code === 'MRp2');
  const mrc2 = p.assessment.results.find((r) => r.criterion.code === 'MRc2');
  async function run() {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ impact: ScenarioImpact }>(`/api/projects/${p.projectId}/certification/scenario`, 'POST', { variantId: Number(variantId) });
      setImpact(res.impact);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const others = p.variants.filter((v) => v.id !== p.settings.designVariantId);
  return (
    <section className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        {[mrp2, mrc2].filter(Boolean).map((r) => (
          <button key={r!.criterion.code} onClick={() => onOpen(r!.criterion.code)} className="rounded-xl border bg-white p-4 text-left text-sm hover:bg-gray-50">
            <div className="flex items-center justify-between"><b>{r!.criterion.code} {r!.criterion.name}</b><StatusBadge status={r!.status} /></div>
            <p className="mt-1 text-xs text-gray-600">{r!.statusReason}</p>
            {r!.criterion.code === 'MRp2' && typeof r!.evaluator?.facts.totalA1a3Kg === 'number' && <p className="mt-1 text-xs">Counted A1–A3 in scope: {tCo2(r!.evaluator.facts.totalA1a3Kg as number)}</p>}
          </button>
        ))}
      </div>
      <div className="space-y-2 rounded-xl border bg-white p-4 text-sm">
        <h3 className="font-medium text-gray-900">What-if: assess another variant</h3>
        <p className="text-xs text-gray-600">
          Variants are the design scenarios. Create a lower-carbon one with the optimizer on a variant&apos;s Optimize tab (it makes an optimized copy; the original stays unchanged), then
          check here how readiness would change. Nothing is saved until you choose it as the design variant above.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <select className="rounded border px-2 py-1" value={variantId} onChange={(e) => setVariantId(e.target.value)}>
            <option value="">— variant —</option>
            {others.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
          <Button size="sm" disabled={!variantId || busy} onClick={run}>{busy ? 'Assessing…' : 'Show impact'}</Button>
          {p.settings.designVariantId && (
            <Link href={`/projects/${p.projectId}/variants/${p.settings.designVariantId}?tab=optimize`} className="text-xs text-blue-700 hover:underline">Open the optimizer for the design variant →</Link>
          )}
        </div>
        {error && <p className="text-xs text-red-700">{error}</p>}
        {impact && (
          <div className="space-y-2 text-xs">
            <ul className="list-disc pl-5 text-gray-700">{impact.statements.map((s) => <li key={s}>{s}</li>)}</ul>
            {impact.changed.length > 0 && (
              <table className="min-w-full divide-y">
                <thead className="bg-gray-50"><tr><Th>Criterion</Th><Th>Status now</Th><Th>With this variant</Th><Th>What changes</Th></tr></thead>
                <tbody className="divide-y">
                  {impact.changed.map((c) => (
                    <tr key={c.code}>
                      <Td className="font-mono text-xs">{c.code}</Td>
                      <Td><StatusBadge status={c.before} /></Td>
                      <Td><StatusBadge status={c.after} /></Td>
                      <Td className="text-xs text-gray-600"><ul className="list-disc pl-4">{c.changes.slice(0, 4).map((x) => <li key={x}>{x}</li>)}</ul></Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

const SAMPLE_QUESTIONS = [
  'What do I need to achieve LEED Gold?',
  'Which prerequisites are still missing?',
  'What material changes could improve my embodied-carbon assessment?',
  'Which criteria can CarbonArchitect evaluate automatically?',
  'What additional data do I need for MRc2?',
  'Which actions should I prioritize?',
];

function AskPanel({ projectId, onOpen }: { projectId: number; onOpen: (c: string) => void }) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{ answer: string; criteria: string[]; actions: CertificationAction[] } | null>(null);
  async function ask(question: string) {
    setQ(question);
    setBusy(true);
    setError(null);
    setAnswer(null);
    try {
      setAnswer(await api(`/api/projects/${projectId}/certification/ask`, 'POST', { question }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-3 rounded-xl border bg-white p-4 text-sm">
      <p className="text-xs text-gray-600">Answers come only from this assessment. Every number and criterion code in an answer is checked against the data; an answer that fails the check is discarded.</p>
      <div className="flex flex-wrap gap-2">
        {SAMPLE_QUESTIONS.map((s) => <button key={s} className="rounded-full border px-3 py-1 text-xs text-gray-700 hover:bg-gray-50" onClick={() => ask(s)}>{s}</button>)}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) ask(q.trim()); }} className="flex gap-2">
        <input className="min-w-0 flex-1 rounded border px-2 py-1" placeholder="Ask about this project's certification readiness" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button size="sm" disabled={busy || q.trim().length < 3}>{busy ? 'Thinking…' : 'Ask'}</Button>
      </form>
      {error && <Banner tone="amber">{error}</Banner>}
      {answer && (
        <div className="space-y-2">
          <p className="whitespace-pre-wrap text-gray-800">{answer.answer}</p>
          {answer.criteria.length > 0 && (
            <p className="flex flex-wrap gap-1 text-xs">Criteria: {answer.criteria.map((c) => <button key={c} className="rounded border px-2 font-mono hover:bg-gray-50" onClick={() => onOpen(c)}>{c}</button>)}</p>
          )}
          {answer.actions.length > 0 && (
            <ul className="list-disc pl-5 text-xs">
              {answer.actions.map((x) => <li key={x.key}>{x.title} {x.link && <Link href={x.link.href} className="text-blue-700 hover:underline">{x.link.label} →</Link>}</li>)}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function HistoryList({ history }: { history: HistoryView[] }) {
  return (
    <section className="rounded-xl border bg-white p-4 text-xs">
      <p className="text-gray-500">Append-only log of inputs and of status changes found when the assessment was re-evaluated.</p>
      <ul className="mt-2 space-y-1">
        {history.map((h) => {
          const changed = h.detail.changed as Record<string, { from: string | null; to: string }> | undefined;
          return (
            <li key={h.id} className="text-gray-700">
              <span className="text-gray-500">{h.createdAt.slice(0, 16).replace('T', ' ')}</span> · {h.criterionCode && <span className="font-mono">{h.criterionCode} </span>}
              {h.event.replace(/_/g, ' ')}
              {changed && Object.keys(changed).length > 0 && (
                <span className="text-gray-500"> — {Object.entries(changed).slice(0, 8).map(([k, v]) => `${k}: ${(v.from ?? 'new').toLowerCase()} → ${v.to.toLowerCase()}`).join('; ')}{Object.keys(changed).length > 8 ? ' …' : ''}</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
