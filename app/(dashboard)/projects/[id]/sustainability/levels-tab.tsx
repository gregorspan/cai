'use client';

import { Details } from '@/components/carbon/ui';
import { COST_FIELDS, LEVELS_FIELDS, PROJECT_FIELDS } from '@/lib/sustainability/fields';
import { LEVELS_SOURCE, MACRO_OBJECTIVES } from '@/lib/sustainability/levels';
import { INDICATOR_LABELS, type IndicatorStatus } from '@/lib/sustainability/types';
import { FieldForm, H, IndicatorBadge, Note, ScenarioPicker, editors, type TabProps } from './shared';

const STATUSES: IndicatorStatus[] = ['calculated', 'reported', 'partial', 'unavailable'];

export function LevelsTab(p: TabProps) {
  const { assessments, edit, scenarios } = p;
  const e = editors(p);
  const stage = p.project.inputs.values['p.levels_stage'];
  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <H sub={`All 16 Level(s) indicators. Values come from your model and LCA where possible; the rest is imported or marked missing.${typeof stage === 'string' ? ` Assessment stage: Level ${stage}.` : ''}`}>Level(s) framework</H>
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-gray-700">
          {assessments.map((a) => (
            <span key={a.scenario.id}>
              <b className="font-medium text-gray-900">{a.scenario.name}:</b>{' '}
              {STATUSES.map((s) => `${a.levels.filter((l) => l.status === s).length} ${INDICATOR_LABELS[s].toLowerCase()}`).join(' · ')}
            </span>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <ScenarioPicker scenarios={scenarios} value={edit.scenario.id} onChange={p.setEditId} label="Details for" />
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500">Indicator · details for {edit.scenario.name}</th>
                {scenarios.map((s) => <th key={s.id} className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500">{s.name}</th>)}
              </tr>
            </thead>
            {MACRO_OBJECTIVES.map((m) => (
              <tbody key={m.n} className="divide-y border-t">
                <tr className="bg-gray-50/60"><td colSpan={scenarios.length + 1} className="px-3 py-1.5 text-xs font-medium text-gray-500">{m.n}. {m.title}</td></tr>
                {edit.levels.filter((l) => l.macro === m.n).map((l) => (
                  <tr key={l.code} className="align-top">
                    <td className="px-3 py-2">
                      <details className="group">
                        <summary className="cursor-pointer list-none text-gray-900 [&::-webkit-details-marker]:hidden">
                          <span className="tabular-nums text-gray-500">{l.code}</span> {l.title} <span className="text-xs text-gray-500">{l.unit}</span>
                        </summary>
                        <div className="mt-2 space-y-1 rounded-lg bg-gray-50 p-3 text-xs text-gray-700">
                          <p><b>Method:</b> {l.methodology}</p>
                          <p><b>Source:</b> {l.source}</p>
                          {l.missing.length > 0 && <p><b>Still needed:</b> {l.missing.join('; ')}</p>}
                        </div>
                      </details>
                    </td>
                    {assessments.map((a) => {
                      const x = a.levels.find((y) => y.code === l.code)!;
                      return (
                        <td key={a.scenario.id} className="px-3 py-2">
                          <div className="tabular-nums text-gray-900">{x.display}</div>
                          <div className="mt-1"><IndicatorBadge status={x.status} /></div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
        <Note>Click an indicator for its method, source and what is still needed. {LEVELS_SOURCE}. Level(s) is a reporting framework without certification; this page does not certify.</Note>
      </section>

      <section className="space-y-3">
        <Details summary="Project data: assessment stage and study period">
          <FieldForm fields={PROJECT_FIELDS.filter((f) => ['p.levels_stage', 'p.study_period'].includes(f.key))} {...e.p} />
        </Details>
        <Details summary={`Scenario data: ${edit.scenario.name} (water, waste, drainage, cost)`}>
          <div className="space-y-6">
            <ScenarioPicker scenarios={scenarios} value={edit.scenario.id} onChange={p.setEditId} />
            <FieldForm fields={LEVELS_FIELDS} {...e.v} />
            <FieldForm fields={COST_FIELDS} {...e.v} />
            <Note>Energy, comfort, circularity and climate data are entered on their own tabs and appear here automatically.</Note>
          </div>
        </Details>
      </section>
    </div>
  );
}
