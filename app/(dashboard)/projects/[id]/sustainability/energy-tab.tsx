'use client';

import { Button } from '@/components/ui/button';
import { Badge, Details } from '@/components/carbon/ui';
import { ENERGY_FIELDS } from '@/lib/sustainability/fields';
import { num, type AssemblyInput } from '@/lib/sustainability/inputs';
import { ROLE_LABELS, SURFACE_SOURCE, assemblyU, compareU, flowForRole, uValue, type BuildUp, type UResult } from '@/lib/sustainability/thermal';
import { cn } from '@/lib/utils';
import { FieldForm, H, Missing, Note, ScenarioPicker, ScenarioTable, editors, fmt, inputCls, type TabProps } from './shared';

const ORIGIN: Record<string, { label: string; tone: 'green' | 'blue' | 'gray' | 'amber' }> = {
  user: { label: 'entered', tone: 'blue' },
  ifc: { label: 'IFC', tone: 'green' },
  reference: { label: 'ISO 10456', tone: 'gray' },
  missing: { label: 'missing', tone: 'amber' },
};

export function EnergyTab(p: TabProps) {
  const { assessments, edit, scenarios } = p;
  const e = editors(p);
  const s = edit.scenario;
  const roles = (['external_wall', 'roof', 'ground_floor'] as const).filter((r) => assessments.some((a) => a.envelope.roles.some((x) => x.role === r)));
  const setLambda = (material: string, lambda: number | null) =>
    p.setVariant(s.id, (i) => {
      const next = { ...i.lambdas };
      if (lambda === null) delete next[material];
      else next[material] = { lambda, source: next[material]?.source ?? 'Entered by the user' };
      return { ...i, lambdas: next };
    });
  const setAssemblies = (fn: (a: AssemblyInput[]) => AssemblyInput[]) => p.setVariant(s.id, (i) => ({ ...i, assemblies: fn(i.assemblies) }));
  const tryReplacement = (b: BuildUp) =>
    setAssemblies((list) => [
      ...list,
      { key: `alt-${Date.now()}`, name: `${b.name} (alternative)`, flow: flowForRole(b.role), replaces: b.key, layers: b.layers.map((l) => ({ material: l.material, thicknessM: l.thicknessM, lambda: uValue([l], 'horizontal', s.inputs.lambdas).layers[0].lambda, source: null })) },
    ]);

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <H sub="Thermal transmittance of the envelope build-ups in your model (ISO 6946), per variant. Lower is better.">Building envelope</H>
        {roles.length ? (
          <ScenarioTable
            scenarios={scenarios}
            head="Element"
            rows={[...roles, 'ua' as const]}
            label={(r) => (r === 'ua' ? <span>Envelope ΣU·A <span className="text-xs text-gray-500">W/K, without thermal bridges</span></span> : <span>{ROLE_LABELS[r]} <span className="text-xs text-gray-500">U, W/m²K</span></span>)}
            cell={(r, j) => {
              const env = assessments[j].envelope;
              if (r === 'ua') return env.uaComplete ? <span className="tabular-nums">{fmt(env.ua, 0)}</span> : <Missing />;
              const x = env.roles.find((y) => y.role === r);
              if (!x) return <span className="text-xs text-gray-400">none in model</span>;
              return x.u === null ? <Missing /> : <span className="tabular-nums">{fmt(x.u, 2)}<span className="ml-1 text-xs text-gray-500">{x.areaM2 ? `${fmt(x.areaM2, 0)} m²` : ''}{x.missing ? ` · ${x.missing} incomplete` : ''}</span></span>;
            }}
          />
        ) : (
          <Note>No envelope build-ups found. They come from IFC layer sets or from bill-of-quantities rows that share an IFC GlobalId and state a thickness.</Note>
        )}
      </section>

      <section className="space-y-3">
        <H sub="Imported from an energy simulation or the national calculation. Not estimated from material data.">Energy demand</H>
        <ScenarioTable
          scenarios={scenarios}
          head="kWh/m²·yr"
          rows={ENERGY_FIELDS.filter((f) => f.kind === 'number' && f.unit === 'kWh/m²·yr')}
          label={(f) => f.label}
          cell={(f, j) => {
            const v = num(assessments[j].scenario.inputs.values, f.key);
            return v === null ? <Missing /> : <span className="tabular-nums" title={assessments[j].scenario.inputs.sources[f.key]}>{fmt(v, 1)}</span>;
          }}
        />
        <Note>
          A lower U-value cuts transmission heat loss through that element in proportion (Q = U·A·ΔT). The change in heating demand is smaller, because ventilation, solar and internal gains stay the same; in summer, more insulation can raise overheating if shading and night ventilation are poor. Use a dynamic simulation (ISO 52016-1) for demand.
        </Note>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <H>Build-ups · {s.name}</H>
          <ScenarioPicker scenarios={scenarios} value={s.id} onChange={p.setEditId} />
        </div>
        {s.buildUps.map((b) => {
          const r = b.ifcU !== null ? null : uValue(b.layers, flowForRole(b.role), s.inputs.lambdas, b.role);
          const u = b.ifcU ?? r?.u ?? null;
          return (
            <Details
              key={b.key}
              summary={
                <span className="flex flex-wrap items-center gap-2">
                  <span>{b.name}</span>
                  <span className="text-xs font-normal text-gray-500">{ROLE_LABELS[b.role]} · {b.count}× · {b.areaM2 ? `${fmt(b.areaM2, 0)} m²` : 'area unknown'}</span>
                  {u === null ? <Badge tone="amber">U missing λ</Badge> : <Badge tone="gray">U = {fmt(u, 2)} W/m²K{b.ifcU !== null ? ' (IFC)' : ''}</Badge>}
                </span>
              }
            >
              {r ? <LayerTable r={r} onLambda={setLambda} /> : <Note>U-value stated in the IFC property set (ThermalTransmittance); layers not recalculated.</Note>}
              <div className="mt-3">
                <Button size="sm" variant="outline" onClick={() => tryReplacement(b)}>Try a material replacement</Button>
              </div>
            </Details>
          );
        })}
      </section>

      {s.inputs.assemblies.length > 0 && (
        <section className="space-y-3">
          <H sub="Change materials or thicknesses and see if thermal performance improves.">Replacements · {s.name}</H>
          {s.inputs.assemblies.map((a, idx) => {
            const after = assemblyU(a, s.inputs.lambdas);
            const base = s.buildUps.find((b) => b.key === a.replaces);
            const before = base ? (base.ifcU ?? uValue(base.layers, flowForRole(base.role), s.inputs.lambdas, base.role).u) : null;
            const cmp = base ? compareU(before, after.u) : null;
            const update = (fn: (x: AssemblyInput) => AssemblyInput) => setAssemblies((list) => list.map((x, i) => (i === idx ? fn(x) : x)));
            return (
              <div key={a.key} className="space-y-3 rounded-xl border bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input aria-label="Name" className={cn(inputCls, 'max-w-md font-medium')} value={a.name} onChange={(ev) => update((x) => ({ ...x, name: ev.target.value || 'Alternative' }))} />
                  <button type="button" className="text-xs text-gray-400 hover:text-red-600" onClick={() => setAssemblies((list) => list.filter((_, i) => i !== idx))}>Remove</button>
                </div>
                <table className="min-w-full text-sm">
                  <thead><tr className="text-left text-xs text-gray-500"><th className="py-1 pr-2 font-medium">Material</th><th className="py-1 pr-2 font-medium">Thickness mm</th><th className="py-1 pr-2 font-medium">λ W/mK</th><th /></tr></thead>
                  <tbody>
                    {a.layers.map((l, li) => (
                      <tr key={li}>
                        <td className="py-1 pr-2"><input aria-label="Material" className={inputCls} value={l.material} onChange={(ev) => update((x) => ({ ...x, layers: x.layers.map((y, k) => (k === li ? { ...y, material: ev.target.value || '?' } : y)) }))} /></td>
                        <td className="py-1 pr-2"><input aria-label="Thickness in mm" type="number" min={1} className={cn(inputCls, 'w-24')} value={Math.round(l.thicknessM * 1000)} onChange={(ev) => update((x) => ({ ...x, layers: x.layers.map((y, k) => (k === li ? { ...y, thicknessM: Math.max(1, Number(ev.target.value) || 1) / 1000 } : y)) }))} /></td>
                        <td className="py-1 pr-2"><input aria-label="Thermal conductivity" type="number" step="any" min={0.001} className={cn(inputCls, 'w-24')} value={l.lambda ?? ''} onChange={(ev) => update((x) => ({ ...x, layers: x.layers.map((y, k) => (k === li ? { ...y, lambda: ev.target.value === '' ? null : Number(ev.target.value) } : y)) }))} /></td>
                        <td className="py-1"><button type="button" className="text-xs text-gray-400 hover:text-red-600" onClick={() => update((x) => ({ ...x, layers: x.layers.length > 1 ? x.layers.filter((_, k) => k !== li) : x.layers }))}>×</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <button type="button" className="text-xs text-blue-700 hover:underline" onClick={() => update((x) => ({ ...x, layers: [...x.layers, { material: 'New layer', thicknessM: 0.05, lambda: null, source: null }] }))}>+ Add layer</button>
                <div className="rounded-lg bg-gray-50 p-3 text-sm">
                  <div className="tabular-nums">Before {fmt(before, 2)} → after {after.u === null ? '–' : fmt(after.u, 2)} W/m²K</div>
                  {cmp && <p className={cn('mt-1', cmp.verdict === 'better' ? 'text-[#138a5f]' : cmp.verdict === 'worse' ? 'text-red-700' : 'text-gray-600')}>{cmp.text}</p>}
                  {after.missing.length > 0 && <p className="mt-1 text-amber-800">λ missing for: {after.missing.join(', ')}.</p>}
                </div>
              </div>
            );
          })}
        </section>
      )}

      <Details summary={`Simulation results: ${s.name}`}>
        <div className="space-y-4">
          <ScenarioPicker scenarios={scenarios} value={s.id} onChange={p.setEditId} />
          <FieldForm fields={ENERGY_FIELDS} {...e.v} />
        </div>
      </Details>
      <Note>U = 1 / (Rsi + Σ d/λ + Rse). Surface resistances: {SURFACE_SOURCE}. λ priority: entered value, IFC material property, ISO 10456 design value; insulation, masonry, screed and render have no generic value and must be entered from the product data.</Note>
    </div>
  );
}

function LayerTable({ r, onLambda }: { r: UResult; onLambda: (material: string, lambda: number | null) => void }) {
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-gray-500">
              <th className="py-1 pr-3 font-medium">Layer</th>
              <th className="py-1 pr-3 text-right font-medium">d mm</th>
              <th className="py-1 pr-3 font-medium">λ W/mK</th>
              <th className="py-1 pr-3 text-right font-medium">R m²K/W</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            <tr className="text-xs text-gray-500"><td className="py-1 pr-3">Inside surface Rsi</td><td /><td /><td className="py-1 pr-3 text-right tabular-nums">{fmt(r.rsi, 2)}</td></tr>
            {r.layers.map((l, i) => (
              <tr key={i}>
                <td className="py-1 pr-3">{l.material}</td>
                <td className="py-1 pr-3 text-right tabular-nums">{fmt(l.thicknessM * 1000, 0)}</td>
                <td className="py-1 pr-3">
                  <div className="flex items-center gap-2">
                    <input
                      aria-label={`λ of ${l.material}`}
                      type="number"
                      step="any"
                      min={0.001}
                      placeholder="enter"
                      defaultValue={l.origin === 'user' ? (l.lambda ?? '') : ''}
                      onBlur={(ev) => onLambda(l.material, ev.target.value === '' ? null : Number(ev.target.value))}
                      className={cn(inputCls, 'w-20')}
                    />
                    {l.origin !== 'user' && l.lambda !== null && <span className="tabular-nums text-gray-700">{fmt(l.lambda, 3)}</span>}
                    <span title={l.source}><Badge tone={ORIGIN[l.origin].tone}>{ORIGIN[l.origin].label}</Badge></span>
                  </div>
                </td>
                <td className="py-1 pr-3 text-right tabular-nums">{fmt(l.r, 3)}</td>
              </tr>
            ))}
            <tr className="text-xs text-gray-500"><td className="py-1 pr-3">Outside surface Rse</td><td /><td /><td className="py-1 pr-3 text-right tabular-nums">{fmt(r.rse, 2)}</td></tr>
            <tr className="font-medium"><td className="py-1 pr-3">U-value</td><td /><td /><td className="py-1 pr-3 text-right tabular-nums">{r.u === null ? '–' : `${fmt(r.u, 3)} W/m²K`}</td></tr>
          </tbody>
        </table>
      </div>
      <ul className="list-disc pl-5 text-xs text-gray-500">{r.limitations.map((x) => <li key={x}>{x}</li>)}</ul>
      <Note>An entered λ applies to every layer of that material in this variant. Hover a badge for the source.</Note>
    </div>
  );
}
