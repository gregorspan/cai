'use client';

import Link from 'next/link';
import { useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Badge, Banner, Details } from '@/components/carbon/ui';
import { AXIS_TEXT, GRID, SERIES } from '@/components/carbon/palette';
import { HAZARDS, ROADMAP_FIELDS, SITE_FIELDS } from '@/lib/sustainability/fields';
import { HAZARD_LEVELS, pathwaySchema, type HazardLevel } from '@/lib/sustainability/inputs';
import { FRAMEWORKS } from '@/lib/sustainability/roadmap';
import { cn } from '@/lib/utils';
import { FieldForm, H, Missing, Note, ScenarioPicker, ScenarioTable, editors, fmt, inputCls, type TabProps } from './shared';

const t = (kg: number | null) => (kg === null ? null : kg / 1000);

export function RoadmapTab(p: TabProps) {
  const { assessments, edit, scenarios, project } = p;
  const e = editors(p);
  const gfa = project.gfaM2;
  const pathway = project.inputs.pathway;
  const anyEnergy = assessments.some((a) => a.roadmap.energyEntered);
  const anyDecarb = assessments.some((a) => a.roadmap.cumulativeDecarbKg !== null);
  const shown = assessments.slice(0, SERIES.length);
  const data = assessments[0].roadmap.years.map((y, i) => ({
    year: y.year,
    pathway: y.pathway,
    ...Object.fromEntries(shown.flatMap((a) => [[`c${a.scenario.id}`, a.roadmap.years[i].intensityConst], [`d${a.scenario.id}`, a.roadmap.years[i].intensityDecarb]])),
  }));

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <H sub="Operational carbon intensity per year until 2050 next to a decarbonisation pathway. Embodied and operational carbon stay separate.">2050 roadmap</H>
        {!anyEnergy ? (
          <Banner>
            No operational energy yet. Enter annual energy use per variant on the <Link href={`/projects/${project.id}/whole-life`} className="underline">whole-life page</Link>; it is reused here.
          </Banner>
        ) : !gfa ? (
          <Banner>Set the floor area on the project page to see carbon intensity per m².</Banner>
        ) : (
          <div className="rounded-xl border bg-white p-4">
            <div className="h-80 w-full" role="img" aria-label="Operational carbon intensity per year until 2050, per variant, with the decarbonisation pathway">
              <ResponsiveContainer>
                <LineChart data={data} margin={{ top: 16, right: 16, left: 8, bottom: 8 }}>
                  <CartesianGrid vertical={false} stroke={GRID} />
                  <XAxis dataKey="year" type="number" domain={['dataMin', 'dataMax']} allowDecimals={false} tick={{ fontSize: 11, fill: AXIS_TEXT }} tickLine={false} axisLine={{ stroke: GRID }} />
                  <YAxis tick={{ fontSize: 11, fill: AXIS_TEXT }} tickLine={false} axisLine={false} width={48} label={{ value: 'kg CO₂e/m²·yr', angle: -90, position: 'insideLeft', fontSize: 11, fill: AXIS_TEXT }} />
                  <Tooltip formatter={(v, name) => [`${Number(v).toFixed(1)} kg CO₂e/m²·yr`, String(name)]} contentStyle={{ borderRadius: 8, border: '1px solid #e5e5e5', fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 12, color: AXIS_TEXT }} iconType="plainline" verticalAlign="top" />
                  {shown.map((a, i) => <Line key={`c${a.scenario.id}`} dataKey={`c${a.scenario.id}`} name={`${a.scenario.name} (constant grid)`} stroke={SERIES[i]} strokeWidth={2} dot={false} isAnimationActive={false} />)}
                  {anyDecarb && shown.map((a, i) => <Line key={`d${a.scenario.id}`} dataKey={`d${a.scenario.id}`} name={`${a.scenario.name} (decarbonising grid)`} stroke={SERIES[i]} strokeDasharray="5 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />)}
                  {pathway && <Line dataKey="pathway" name={pathway.name} stroke="#1f1f1d" strokeDasharray="2 3" strokeWidth={1.5} dot={false} connectNulls isAnimationActive={false} />}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <Note>The range between solid and dashed lines is the uncertainty from the grid assumption. {pathway ? `Pathway: ${pathway.source}.` : 'Add a pathway below to see when a variant would exceed it.'}</Note>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <ScenarioTable
          scenarios={scenarios}
          head="Until 2050"
          rows={['upfront', 'eol', 'op', 'opd', 'strand', 'zeb', 'heat'] as const}
          label={(r) =>
            ({
              upfront: <span>Embodied, upfront A1–A5 <span className="text-xs text-gray-500">t CO₂e, year 0</span></span>,
              eol: <span>Embodied, end of life C1–C4 <span className="text-xs text-gray-500">t CO₂e, as declared</span></span>,
              op: <span>Operational to 2050, constant grid <span className="text-xs text-gray-500">t CO₂e</span></span>,
              opd: <span>Operational to 2050, decarbonising grid <span className="text-xs text-gray-500">t CO₂e</span></span>,
              strand: <span>Above the pathway from</span>,
              zeb: <span>On-site fossil fuels <span className="text-xs text-gray-500">ZEB excludes them</span></span>,
              heat: <span>Time outside comfort range, today → 2050 climate <span className="text-xs text-gray-500">%</span></span>,
            })[r]
          }
          cell={(r, j) => {
            const x = assessments[j].roadmap;
            switch (r) {
              case 'upfront': return <span className="tabular-nums">{fmt(t(x.embodiedUpfrontKg), 1)}</span>;
              case 'eol': return <span className="tabular-nums">{fmt(t(x.embodiedEolKg), 1)}</span>;
              case 'op': return x.cumulativeConstKg === null ? <Missing /> : <span className="tabular-nums">{fmt(t(x.cumulativeConstKg), 1)}{x.renovationKg ? <span className="ml-1 text-xs text-gray-500">+{fmt(t(x.renovationKg), 1)} renovation</span> : null}</span>;
              case 'opd': return x.cumulativeDecarbKg === null ? <Missing /> : <span className="tabular-nums">{fmt(t(x.cumulativeDecarbKg), 1)}</span>;
              case 'strand': return !pathway || !x.energyEntered || !gfa ? <Missing /> : x.strandingConst ? <Badge tone="red">{x.strandingConst}</Badge> : <Badge tone="green">below until 2050</Badge>;
              case 'zeb': return !x.energyEntered ? <Missing /> : x.fossilOnSite.length ? <Badge tone="amber">{x.fossilOnSite.join(', ').replace(/_/g, ' ')}</Badge> : <Badge tone="green">none</Badge>;
              case 'heat': return x.overheatNow === null && x.overheat2050 === null ? <Missing /> : <span className="tabular-nums">{fmt(x.overheatNow, 1)} → {fmt(x.overheat2050, 1)}</span>;
            }
          }}
        />
        {assessments.some((a) => a.roadmap.rowsWithoutFactor > 0) && <Note>Energy rows without an emission factor are not counted; add the factor on the whole-life page.</Note>}
        <Details summary="Assumptions">
          <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">{edit.roadmap.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
        </Details>
      </section>

      <section className="space-y-3">
        <H sub="Binding rules and voluntary benchmarks are different things. Nothing here claims compliance.">Regulation and benchmarks</H>
        <ul className="grid gap-3 md:grid-cols-2">
          {FRAMEWORKS.map((f) => (
            <li key={f.name} className="rounded-xl border bg-white p-4 text-sm">
              <div className="flex items-center justify-between gap-2"><span className="font-medium text-gray-900">{f.name}</span><Badge tone={f.kind === 'binding' ? 'blue' : 'gray'}>{f.kind}</Badge></div>
              <p className="mt-1 text-gray-600">{f.what}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3">
        <Details summary="Climate risks for the location (all scenarios)">
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {HAZARDS.map((h) => (
                <label key={h.key} className="text-sm text-gray-800">
                  {h.label} <span className="text-xs text-gray-500">{h.group}</span>
                  <select className={inputCls} value={project.inputs.hazards[h.key] ?? ''} onChange={(ev) => p.setProject((i) => ({ ...i, hazards: { ...i.hazards, [h.key]: (ev.target.value || null) as HazardLevel | null } }))}>
                    <option value="">Not rated</option>
                    {HAZARD_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <FieldForm fields={SITE_FIELDS.filter((f) => ['p.climate_risk_done', 'p.adaptation_done', 'p.grid_2050'].includes(f.key))} {...e.p} />
            <Note>Rate hazards from national hazard maps or a climate risk study (e.g. Copernicus, national flood maps). The app does not look up location data.</Note>
          </div>
        </Details>
        <Details summary={`Decarbonisation pathway${pathway ? `: ${pathway.name}` : ''}`}>
          <PathwayEditor key={JSON.stringify(pathway)} value={pathway} onChange={(v) => p.setProject((i) => ({ ...i, pathway: v }))} />
        </Details>
        <Details summary={`Future climate and renovation: ${edit.scenario.name}`}>
          <div className="space-y-4">
            <ScenarioPicker scenarios={scenarios} value={edit.scenario.id} onChange={p.setEditId} />
            <FieldForm fields={ROADMAP_FIELDS} {...e.v} />
          </div>
        </Details>
      </section>
    </div>
  );
}

function PathwayEditor({ value, onChange }: { value: TabProps['project']['inputs']['pathway']; onChange: (v: TabProps['project']['inputs']['pathway']) => void }) {
  const [name, setName] = useState(value?.name ?? '');
  const [source, setSource] = useState(value?.source ?? '');
  const [points, setPoints] = useState(value?.points.map((x) => `${x.year}: ${x.value}`).join('\n') ?? '');
  const [error, setError] = useState<string | null>(null);
  const apply = () => {
    if (!name && !source && !points.trim()) return onChange(null);
    const parsed = points.split(/[\n,;]+/).map((l) => l.trim()).filter(Boolean).map((l) => {
      const [y, v] = l.split(/[:=\s]+/).map(Number);
      return { year: y, value: v };
    });
    const r = pathwaySchema.safeParse({ name, source, points: parsed });
    if (!r.success) return setError('Give a name, a source and at least two lines like “2030: 25”.');
    setError(null);
    onChange(r.data);
  };
  return (
    <div className="space-y-3 text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Name<input className={inputCls} placeholder="e.g. CRREM 1.5 °C, residential, Slovenia" value={name} onChange={(ev) => setName(ev.target.value)} /></label>
        <label>Source and licence<input className={inputCls} placeholder="e.g. CRREM pathways v2.x, used under CRREM terms" value={source} onChange={(ev) => setSource(ev.target.value)} /></label>
      </div>
      <label className="block">Operational carbon intensity, kg CO₂e/m²·yr, one “year: value” per line
        <textarea className={cn(inputCls, 'h-28 py-1 font-mono')} value={points} onChange={(ev) => setPoints(ev.target.value)} placeholder={'2025: 30\n2030: 20\n2040: 9\n2050: 2'} />
      </label>
      {error && <p className="text-red-700">{error}</p>}
      <button type="button" onClick={apply} className="rounded-md border px-3 py-1 hover:bg-gray-50">Apply pathway</button>
      <Note>No pathway is bundled. CRREM publishes pathways under its own terms of use; check the licence before commercial use and enter the values for your asset type and country.</Note>
    </div>
  );
}
