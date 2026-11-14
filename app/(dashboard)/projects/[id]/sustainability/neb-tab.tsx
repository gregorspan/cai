'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Banner, Details } from '@/components/carbon/ui';
import { metricRows, tradeOff } from '@/lib/sustainability/dashboard';
import { NEB_VALUES, type NebValue } from '@/lib/sustainability/inputs';
import { NEB_INFO, NEB_PRINCIPLES, NEB_SOURCE, qualitative } from '@/lib/sustainability/neb';
import { cn } from '@/lib/utils';
import { FieldForm, H, Missing, Note, ScenarioPicker, editors, fmt, inputCls, type TabProps } from './shared';

function Level({ n }: { n: number | null }) {
  if (n === null) return <Missing />;
  return (
    <span className="inline-flex items-center gap-1" title={n === 0 ? 'Not addressed' : `Ambition level ${n}`}>
      {[1, 2, 3].map((i) => <span key={i} className={cn('h-2 w-2 rounded-full', i <= n ? 'bg-[#1baf7a]' : 'bg-gray-200')} />)}
    </span>
  );
}

export function NebTab(p: TabProps) {
  const { assessments, edit, scenarios, project } = p;
  const e = editors(p);
  const rows = useMemo(() => metricRows(assessments, project), [assessments, project]);
  const conflicts = useMemo(() => {
    const out: string[] = [];
    for (let i = 0; i < scenarios.length; i++)
      for (let j = i + 1; j < scenarios.length; j++) {
        const t = tradeOff(rows, scenarios[i].id, scenarios[j].id);
        if (t?.nebConflict) out.push(t.nebConflict);
      }
    return out;
  }, [rows, scenarios]);
  const [draft, setDraft] = useState<{ value: NebValue; text: string }>({ value: 'beautiful', text: '' });

  const addDecision = () => {
    if (!draft.text.trim()) return;
    p.setVariant(edit.scenario.id, (i) => ({ ...i, decisions: [...i.decisions, { id: `${Date.now()}`, value: draft.value, text: draft.text.trim(), date: new Date().toISOString().slice(0, 10) }] }));
    setDraft({ ...draft, text: '' });
  };

  return (
    <div className="space-y-8">
      <H sub="Beyond carbon: is the design sustainable, beautiful and inclusive? Measured values and the design team’s qualitative assessment are shown separately. No overall NEB score is given.">New European Bauhaus</H>

      {conflicts.length > 0 && (
        <Banner>
          <div className="font-medium">Environment vs occupant experience</div>
          <ul className="mt-1 space-y-0.5">{conflicts.map((c) => <li key={c}>{c}</li>)}</ul>
        </Banner>
      )}

      {NEB_VALUES.map((value) => {
        const info = NEB_INFO[value];
        const quant = rows.filter((r) => r.def.neb === value);
        const qual = info.fields.filter((f) => f.kind === 'choice');
        return (
          <section key={value} className="space-y-3">
            <div>
              <h3 className="font-medium text-gray-900">{info.title}</h3>
              <p className="text-sm text-gray-600">{info.text}</p>
            </div>
            <div className="overflow-x-auto rounded-xl border bg-white">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500">Measured / calculated</th>
                    {scenarios.map((s) => <th key={s.id} className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500">{s.name}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {quant.map((r) => (
                    <tr key={r.def.key}>
                      <td className="px-3 py-2 text-gray-800">{r.def.label} <span className="text-xs text-gray-500">{r.def.unit}</span></td>
                      {r.values.map((v) => (
                        <td key={v.id} className={cn('px-3 py-2 tabular-nums', r.best.includes(v.id) && 'font-semibold text-[#138a5f]')} title={v.source}>
                          {v.value === null ? <Missing /> : fmt(v.value, r.def.digits)}
                          {v.quality === 'subjective' && <span className="ml-1 text-xs font-normal text-gray-400">survey</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {value === 'together' && (
                    <tr>
                      <td className="px-3 py-2 text-gray-800">Step-free access</td>
                      {assessments.map((a) => {
                        const x = a.scenario.inputs.values['neb.step_free'];
                        return <td key={a.scenario.id} className="px-3 py-2">{typeof x === 'boolean' ? (x ? 'Yes' : 'No') : <Missing />}</td>;
                      })}
                    </tr>
                  )}
                </tbody>
                {qual.length > 0 && (
                  <tbody className="divide-y border-t">
                    <tr className="bg-gray-50/60"><td colSpan={scenarios.length + 1} className="px-3 py-1.5 text-xs font-medium text-gray-500">Qualitative · design team assessment (NEB Compass ambition levels)</td></tr>
                    {qual.map((f) => (
                      <tr key={f.key}>
                        <td className="px-3 py-2 text-gray-800">{f.label}</td>
                        {assessments.map((a) => <td key={a.scenario.id} className="px-3 py-2"><Level n={qualitative(a.scenario, [f])[0].level} /></td>)}
                      </tr>
                    ))}
                  </tbody>
                )}
              </table>
            </div>
          </section>
        );
      })}

      <section className="space-y-3">
        <div>
          <h3 className="font-medium text-gray-900">Working principles</h3>
          <p className="text-sm text-gray-600">How the project is made: with whom and across which disciplines.</p>
        </div>
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="min-w-full text-sm">
            <tbody className="divide-y">
              {NEB_PRINCIPLES.map((f) => (
                <tr key={f.key}>
                  <td className="px-3 py-2 text-gray-800">{f.label}</td>
                  {assessments.map((a) => <td key={a.scenario.id} className="px-3 py-2"><span className="mr-2 text-xs text-gray-500">{a.scenario.name}</span><Level n={qualitative(a.scenario, [f])[0].level} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <ScenarioPicker scenarios={scenarios} value={edit.scenario.id} onChange={p.setEditId} />
        <Details summary={`Design decisions and feedback: ${edit.scenario.name} (${edit.scenario.inputs.decisions.length})`}>
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <select aria-label="NEB value" className={cn(inputCls, 'w-auto')} value={draft.value} onChange={(ev) => setDraft({ ...draft, value: ev.target.value as NebValue })}>
                {NEB_VALUES.map((v) => <option key={v} value={v}>{NEB_INFO[v].title}</option>)}
              </select>
              <input aria-label="Decision or feedback" placeholder="e.g. Exposed CLT ceilings kept for warmth; acoustic topping added after user workshop" className={cn(inputCls, 'min-w-64 flex-1')} value={draft.text} onChange={(ev) => setDraft({ ...draft, text: ev.target.value })} onKeyDown={(ev) => ev.key === 'Enter' && addDecision()} />
              <Button size="sm" variant="outline" onClick={addDecision}>Add</Button>
            </div>
            <ul className="divide-y text-sm">
              {edit.scenario.inputs.decisions.map((d) => (
                <li key={d.id} className="flex items-start justify-between gap-3 py-2">
                  <span><span className="text-xs text-gray-500">{d.date} · {NEB_INFO[d.value].title}</span><br />{d.text}</span>
                  <button type="button" className="text-xs text-gray-400 hover:text-red-600" onClick={() => p.setVariant(edit.scenario.id, (i) => ({ ...i, decisions: i.decisions.filter((x) => x.id !== d.id) }))}>Remove</button>
                </li>
              ))}
            </ul>
          </div>
        </Details>
        <Details summary={`Qualitative assessment: ${edit.scenario.name}`}>
          <div className="space-y-6">
            <FieldForm fields={NEB_INFO.beautiful.fields} {...e.v} />
            <FieldForm fields={NEB_INFO.together.fields} {...e.v} />
            <FieldForm fields={NEB_PRINCIPLES} {...e.v} />
            <Note>Comfort values (daylight, overheating, acoustics, occupant survey) are entered on the Comfort tab.</Note>
          </div>
        </Details>
      </section>
      <Note>{NEB_SOURCE}. Self-assessment by the design team; not an NEB label or award.</Note>
    </div>
  );
}
