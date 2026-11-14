'use client';

import { Badge, Details } from '@/components/carbon/ui';
import { COMFORT_FIELDS } from '@/lib/sustainability/fields';
import { FEEDBACK_ITEMS, comfortOrigin, emissionLabels } from '@/lib/sustainability/comfort';
import type { Feedback } from '@/lib/sustainability/inputs';
import { cn } from '@/lib/utils';
import { FieldForm, H, Missing, Note, ScenarioPicker, ScenarioTable, editors, fmt, inputCls, type TabProps } from './shared';

export function ComfortTab(p: TabProps) {
  const { assessments, edit, scenarios } = p;
  const e = editors(p);
  const s = edit.scenario;
  const rows = assessments[0].comfort.map((c) => c.key);
  const best = (key: string) => {
    const vals = assessments.map((a) => a.comfort.find((c) => c.key === key)!).filter((c) => c.value !== null);
    if (vals.length < 2) return null;
    const better = vals[0].better;
    const target = better === 'lower' ? Math.min(...vals.map((c) => c.value!)) : Math.max(...vals.map((c) => c.value!));
    return vals.every((c) => c.value === target) ? null : target;
  };
  const fb = s.inputs.feedback;
  const setFb = (patch: Partial<Feedback> | null) =>
    p.setVariant(s.id, (i) => ({ ...i, feedback: patch === null ? null : ({ respondents: 1, ...(i.feedback ?? {}), ...patch } as Feedback) }));

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <H sub="Indoor environmental quality per variant, from simulations or measurements you enter. Nothing is estimated.">Comfort and indoor quality</H>
        <ScenarioTable
          scenarios={scenarios}
          head="Technical indicator"
          rows={rows}
          label={(k) => {
            const c = assessments[0].comfort.find((x) => x.key === k)!;
            return <span>{c.label} <span className="text-xs text-gray-500">{c.unit} · {c.standard}</span></span>;
          }}
          cell={(k, j) => {
            const c = assessments[j].comfort.find((x) => x.key === k)!;
            if (c.value === null) return <Missing />;
            const b = best(k);
            return (
              <span title={c.source ?? undefined}>
                <span className={cn('tabular-nums', b === c.value ? 'font-semibold text-[#138a5f]' : 'text-gray-800')}>{fmt(c.value, c.unit === 'ppm' || c.unit === 'dB' ? 0 : 1)}</span>
                {c.judgement && <span className="ml-2"><Badge tone={c.tone === 'gray' ? 'gray' : c.tone}>{c.judgement}</Badge></span>}
              </span>
            );
          }}
        />
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-gray-500">
          {assessments.map((a) => {
            const l = emissionLabels(a.scenario);
            return <span key={a.scenario.id}>{a.scenario.name}: {comfortOrigin(a.scenario) ?? 'origin not stated'} · low-emission labels for {l.labelled} of {l.total} materials</span>;
          })}
        </div>
        <Note>Best value in green where a comparison is possible. Trade-offs with carbon and cost are on the Overview tab. Material emission labels (VOC) are entered per material on the Circularity tab.</Note>
      </section>

      <section className="space-y-3">
        <H sub="Subjective, kept apart from technical measurements. Aggregated scores only: no names or individual answers are stored.">Occupant feedback</H>
        <ScenarioTable
          scenarios={scenarios}
          head="Mean score, 1 (very poor) – 5 (very good)"
          rows={[...FEEDBACK_ITEMS]}
          label={([, label]) => label}
          cell={([k], j) => {
            const f = assessments[j].scenario.inputs.feedback;
            const v = f?.[k];
            return v == null ? <Missing /> : <span className="tabular-nums">{fmt(v, 1)} <span className="text-xs text-gray-400">n={f!.respondents}</span></span>;
          }}
        />
      </section>

      <Details summary={`Enter data: ${s.name}`}>
        <div className="space-y-6">
          <ScenarioPicker scenarios={scenarios} value={s.id} onChange={p.setEditId} />
          <FieldForm fields={COMFORT_FIELDS} {...e.v} />
          <div className="space-y-2 border-t pt-4">
            <div className="text-sm font-medium text-gray-900">Occupant survey (aggregated)</div>
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-7">
              <label className="text-xs text-gray-600">Respondents<input type="number" min={1} className={inputCls} value={fb?.respondents ?? ''} onChange={(ev) => setFb(ev.target.value === '' ? null : { respondents: Math.max(1, Math.round(Number(ev.target.value))) })} /></label>
              {FEEDBACK_ITEMS.map(([k, label]) => (
                <label key={k} className="text-xs text-gray-600">{label}<input type="number" min={1} max={5} step={0.1} disabled={!fb} className={inputCls} value={fb?.[k] ?? ''} onChange={(ev) => setFb({ [k]: ev.target.value === '' ? null : Math.min(5, Math.max(1, Number(ev.target.value))) })} /></label>
              ))}
              <label className="text-xs text-gray-600">Survey date<input type="date" disabled={!fb} className={inputCls} value={fb?.date ?? ''} onChange={(ev) => setFb({ date: ev.target.value || null })} /></label>
            </div>
            <Note>Questions: “How satisfied are you with … thermal comfort / air quality / light and view / acoustics / the space overall?” on a 5-point scale. Enter the number of respondents first.</Note>
          </div>
        </div>
      </Details>
    </div>
  );
}
