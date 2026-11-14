'use client';

import { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, Banner } from '@/components/carbon/ui';
import { OBJECTIVES, QUALITY_LABELS, focusWins, metricRows, tradeOff, type MetricRow } from '@/lib/sustainability/dashboard';
import { ALIGNMENT_LABELS, type Alignment } from '@/lib/sustainability/taxonomy';
import { cn } from '@/lib/utils';
import { H, Missing, Note, fmt, inputCls, type TabProps } from './shared';

const ALIGN_TONE: Record<Alignment, 'green' | 'red' | 'amber' | 'gray'> = { potentially_aligned: 'green', not_aligned: 'red', incomplete: 'amber', not_eligible: 'gray' };
type Explanation = { summary: string; strengths: string[]; risks: string[]; missing_information: string[] };

export function OverviewTab(p: TabProps) {
  const { assessments, project, scenarios } = p;
  const focus = project.inputs.focus;
  const rows = useMemo(() => metricRows(assessments, project), [assessments, project]);
  const [aId, setAId] = useState(scenarios[0].id);
  const [bId, setBId] = useState(scenarios[1]?.id ?? scenarios[0].id);
  const trade = aId !== bId ? tradeOff(rows, aId, bId) : null;
  const wins = focusWins(rows, focus);
  const shown = rows.filter((r) => !focus.length || r.def.objectives.some((o) => focus.includes(o)));
  const [ai, setAi] = useState<{ loading: boolean; data?: Explanation; unsupported?: string[]; error?: string }>({ loading: false });

  const toggle = (k: string) => p.setProject((i) => ({ ...i, focus: i.focus.includes(k) ? i.focus.filter((x) => x !== k) : [...i.focus, k] }));

  async function explain() {
    setAi({ loading: true });
    try {
      const res = await fetch(`/api/projects/${project.id}/sustainability/explain`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ a_id: aId, b_id: bId === aId ? null : bId, focus }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? 'Explanation failed');
      setAi({ loading: false, data: j.explanation, unsupported: j.unsupported_numbers });
    } catch (e) {
      setAi({ loading: false, error: (e as Error).message });
    }
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <H sub="Pick the objectives that matter for this project. The table and the summary follow your choice; there is no overall score.">What matters most?</H>
        <div className="flex flex-wrap gap-2">
          {OBJECTIVES.map((o) => (
            <button
              key={o.key}
              type="button"
              title={o.title}
              onClick={() => toggle(o.key)}
              className={cn('rounded-full border px-3 py-1 text-sm', focus.includes(o.key) ? 'border-gray-900 bg-gray-900 text-white' : 'bg-white text-gray-700 hover:border-gray-400')}
            >
              {o.label}
            </button>
          ))}
        </div>
        {wins.some((w) => w.of > 0) && (
          <p className="text-sm text-gray-700">
            {wins.map((w, i) => (
              <span key={w.id}>
                {i > 0 && ' · '}
                <b className="font-medium text-gray-900">{w.name}</b> best on {w.wins} of {w.of} compared metrics
              </span>
            ))}
            <span className="text-gray-500">{focus.length ? ' (in your focus)' : ''}.</span>
          </p>
        )}
      </section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {assessments.map((a) => (
          <div key={a.scenario.id} className="rounded-xl border bg-white p-4">
            <div className="flex items-start justify-between gap-2">
              <span className="font-medium text-gray-900">{a.scenario.name}</span>
              <Badge tone={ALIGN_TONE[a.taxonomy.alignment]}>EU Taxonomy: {ALIGNMENT_LABELS[a.taxonomy.alignment]}</Badge>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <div><dt className="text-xs text-gray-500">A1–A3</dt><dd className="tabular-nums">{fmt(a.scenario.totals.perM2A1A3, 0)} <span className="text-xs text-gray-500">kg/m²</span></dd></div>
              <div><dt className="text-xs text-gray-500">Level(s) indicators with data</dt><dd className="tabular-nums">{a.levels.filter((l) => l.status !== 'unavailable').length} / 16</dd></div>
            </dl>
          </div>
        ))}
      </section>

      <section className="space-y-3">
        <H sub="Best value per metric in green. Bars compare scenarios within a row. Missing values stay missing.">Scenario comparison</H>
        <MetricTable rows={shown} scenarios={scenarios} />
        <Note>Calculated = by this app from the model and LCA. Entered / imported = from simulations, measurements or documents you entered (source shown on hover). Occupant feedback is subjective and kept apart from technical values.</Note>
      </section>

      {scenarios.length > 1 && (
        <section className="space-y-3 rounded-xl border bg-white p-4">
          <div className="flex flex-wrap items-end gap-3">
            <H>Trade-offs</H>
            <select aria-label="First scenario" className={cn(inputCls, 'w-auto')} value={aId} onChange={(e) => setAId(Number(e.target.value))}>
              {scenarios.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <span className="pb-1 text-sm text-gray-500">vs</span>
            <select aria-label="Second scenario" className={cn(inputCls, 'w-auto')} value={bId} onChange={(e) => setBId(Number(e.target.value))}>
              {scenarios.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          {trade ? (
            <div className="grid gap-4 text-sm md:grid-cols-2">
              <div><div className="font-medium text-gray-900">{trade.a} is better on</div><p className="text-gray-700">{trade.aBetter.join(', ') || 'no compared metric'}</p></div>
              <div><div className="font-medium text-gray-900">{trade.b} is better on</div><p className="text-gray-700">{trade.bBetter.join(', ') || 'no compared metric'}</p></div>
              {trade.nebConflict && <div className="md:col-span-2"><Banner>{trade.nebConflict}</Banner></div>}
            </div>
          ) : (
            <Note>Pick two different scenarios.</Note>
          )}
        </section>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <H sub="Plain-language summary for investors, written from the calculated numbers above.">Investor summary</H>
          <Button variant="outline" size="sm" onClick={explain} disabled={ai.loading}>
            <Sparkles className="mr-1 h-4 w-4" /> {ai.loading ? 'Writing…' : ai.data ? 'Write again' : 'Write summary'}
          </Button>
        </div>
        {ai.error && <Banner tone="red">{ai.error}</Banner>}
        {ai.data && (
          <div className="space-y-3 rounded-xl border bg-white p-4 text-sm text-gray-800">
            <p>{ai.data.summary}</p>
            {(
              [
                ['Strengths', ai.data.strengths],
                ['Risks and trade-offs', ai.data.risks],
                ['Missing information', ai.data.missing_information],
              ] as const
            ).map(([title, items]) =>
              items.length ? (
                <div key={title}>
                  <div className="font-medium text-gray-900">{title}</div>
                  <ul className="list-disc pl-5 text-gray-700">{items.map((x) => <li key={x}>{x}</li>)}</ul>
                </div>
              ) : null,
            )}
            {ai.unsupported && ai.unsupported.length > 0 && <Banner>These numbers in the text are not in the calculated results, check them: {ai.unsupported.join(', ')}.</Banner>}
            <Note>AI-written from saved data. Save your changes first so the summary uses them.</Note>
          </div>
        )}
      </section>
    </div>
  );
}

function MetricTable({ rows, scenarios }: { rows: MetricRow[]; scenarios: { id: number; name: string }[] }) {
  const groups = OBJECTIVES.map((o) => ({ o, rows: rows.filter((r) => r.def.objectives[0] === o.key) })).filter((g) => g.rows.length);
  return (
    <div className="overflow-x-auto rounded-xl border bg-white">
      <table className="min-w-full text-sm">
        <thead className="bg-gray-50">
          <tr>
            <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500">Metric</th>
            {scenarios.map((s) => <th key={s.id} className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500">{s.name}</th>)}
          </tr>
        </thead>
        {groups.map(({ o, rows: rs }) => (
          <tbody key={o.key} className="divide-y border-t">
            <tr className="bg-gray-50/60"><td colSpan={scenarios.length + 1} className="px-3 py-1.5 text-xs font-medium text-gray-500">{o.title}</td></tr>
            {rs.map((r) => {
              const max = Math.max(...r.values.map((v) => Math.abs(v.value ?? 0)), 1e-9);
              return (
                <tr key={r.def.key} className="align-top">
                  <td className="px-3 py-2">
                    <div className="text-gray-900">{r.def.label} <span className="text-xs text-gray-500">{r.def.unit}</span></div>
                    {r.explanation && <div className="mt-0.5 max-w-md text-xs text-gray-500">{r.explanation}</div>}
                  </td>
                  {r.values.map((v) => (
                    <td key={v.id} className="px-3 py-2" title={v.value === null ? 'Not entered or not calculable' : `${QUALITY_LABELS[v.quality]}: ${v.source}`}>
                      {v.value === null ? (
                        <Missing />
                      ) : (
                        <>
                          <span className={cn('tabular-nums', r.best.includes(v.id) ? 'font-semibold text-[#138a5f]' : 'text-gray-800')}>{r.def.key === 'stranding' && v.value > 2050 ? 'after 2050' : fmt(v.value, r.def.digits)}</span>
                          {v.quality === 'subjective' && <span className="ml-1 text-xs text-gray-400">survey</span>}
                          <div className="mt-1 h-1 w-24 overflow-hidden rounded-full bg-gray-100">
                            <div className={cn('h-full rounded-full', r.best.includes(v.id) ? 'bg-[#1baf7a]' : 'bg-gray-300')} style={{ width: `${Math.max(4, (Math.abs(v.value) / max) * 100)}%` }} />
                          </div>
                        </>
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}
