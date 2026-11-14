'use client';

import { Details } from '@/components/carbon/ui';
import { LEVELS_FIELDS, TAXONOMY_FIELDS } from '@/lib/sustainability/fields';
import { CONNECTION_LABELS, DISASSEMBLY_SOURCE, type CircularityResult } from '@/lib/sustainability/circularity';
import { CONNECTIONS, EOL_ROUTES, type MaterialCirc } from '@/lib/sustainability/inputs';
import { cn } from '@/lib/utils';
import { FieldForm, H, Missing, Note, ScenarioPicker, ScenarioTable, editors, fmt, inputCls, type TabProps } from './shared';

const share = (x: { pct: number | null; coveragePct: number }) =>
  x.pct === null ? <Missing /> : <span className="tabular-nums">{fmt(x.pct, 0)}%<span className="ml-1 text-xs text-gray-400">of {fmt(x.coveragePct, 0)}% mass</span></span>;

const ROWS: { label: string; hint: string; cell: (c: CircularityResult) => React.ReactNode }[] = [
  { label: 'Recycled content', hint: 'what the materials are made of', cell: (c) => share(c.recycledContent) },
  { label: 'Reusable at end of life', hint: 'can be used again as is', cell: (c) => share(c.reusable) },
  { label: 'Recyclable at end of life', hint: 'can be reprocessed into new material', cell: (c) => share(c.recyclable) },
  { label: 'Reversible connections', hint: 'dry or mechanical, ISO 20887', cell: (c) => share(c.reversible) },
  { label: 'Replacements in study period', hint: 'from RICS service lives', cell: (c) => <span className="tabular-nums">{c.replacements}</span> },
  { label: 'EPDs declaring module D', hint: 'reuse/recycling potential declared', cell: (c) => <span className="tabular-nums">{c.epdModuleD} of {c.rows.length}</span> },
  { label: 'C&D waste recovered', hint: 'site waste', cell: (c) => (c.cdwRecoveryPct === null ? <Missing /> : <span className="tabular-nums">{fmt(c.cdwRecoveryPct, 0)}%</span>) },
  { label: 'Data documented', hint: 'vs assumed', cell: (c) => <span className="tabular-nums">{fmt(c.documentedPct, 0)}% of materials</span> },
];

const tri = (v: boolean | null | undefined) => (v === true ? 'yes' : v === false ? 'no' : '');

export function CircularityTab(p: TabProps) {
  const { assessments, edit, scenarios } = p;
  const e = editors(p);
  const s = edit.scenario;
  const set = (material: string, patch: Partial<MaterialCirc>) => p.setVariant(s.id, (i) => ({ ...i, materials: { ...i.materials, [material]: { ...(i.materials[material] ?? {}), ...patch } } }));
  const sel = cn(inputCls, 'h-7 w-auto px-1 text-xs');

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <H sub="Beyond carbon: what the materials are made of, what happens to them later and how easily they come apart. Only documented or entered properties count.">Circularity</H>
        <ScenarioTable scenarios={scenarios} head="Mass-weighted" rows={ROWS} label={(r) => <span>{r.label} <span className="text-xs text-gray-500">{r.hint}</span></span>} cell={(r, j) => r.cell(assessments[j].circularity)} />
        <Note>Recycled, recyclable and reusable are different things and kept apart. “of X% mass” = share of the material mass for which the property is known.</Note>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <H>Materials · {s.name}</H>
          <ScenarioPicker scenarios={scenarios} value={s.id} onChange={p.setEditId} />
        </div>
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-3 py-2 font-medium">Material</th>
                <th className="px-3 py-2 text-right font-medium">Mass</th>
                <th className="px-3 py-2 font-medium">Service life</th>
                <th className="px-3 py-2 font-medium">Recycled %</th>
                <th className="px-3 py-2 font-medium">Reusable</th>
                <th className="px-3 py-2 font-medium">Recyclable</th>
                <th className="px-3 py-2 font-medium">End of life</th>
                <th className="px-3 py-2 font-medium">Connection</th>
                <th className="px-3 py-2 font-medium">Emission label</th>
                <th className="px-3 py-2 font-medium">Basis</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {edit.circularity.rows.map((r) => (
                <tr key={r.materialText} className="align-top">
                  <td className="px-3 py-2">
                    <div className="text-gray-900">{r.materialText}</div>
                    <div className="text-xs text-gray-500">{r.epdName ?? 'no EPD'}{r.declaresD ? ' · EPD declares D' : ''}</div>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.massKg === null ? <Missing /> : `${fmt(r.massKg / 1000, 1)} t`}<div className="text-xs text-gray-400">{r.sharePct === null ? '' : `${fmt(r.sharePct, 0)}%`}</div></td>
                  <td className="px-3 py-2 text-xs text-gray-600" title={r.serviceLifeSource}>{r.serviceLifeYears ? `${r.serviceLifeYears} yr · ${r.replacements}× replaced` : 'whole period'}</td>
                  <td className="px-3 py-2"><input aria-label="Recycled content %" type="number" min={0} max={100} className={cn(inputCls, 'h-7 w-16 text-xs')} value={r.data.recycledPct ?? ''} onChange={(ev) => set(r.materialText, { recycledPct: ev.target.value === '' ? null : Math.min(100, Math.max(0, Number(ev.target.value))) })} /></td>
                  {(['reusable', 'recyclable'] as const).map((k) => (
                    <td key={k} className="px-3 py-2">
                      <select aria-label={k} className={sel} value={tri(r.data[k])} onChange={(ev) => set(r.materialText, { [k]: ev.target.value === '' ? null : ev.target.value === 'yes' })}>
                        <option value="">–</option><option value="yes">yes</option><option value="no">no</option>
                      </select>
                    </td>
                  ))}
                  <td className="px-3 py-2">
                    <select aria-label="End-of-life route" className={sel} value={r.data.eol ?? ''} onChange={(ev) => set(r.materialText, { eol: (ev.target.value || null) as MaterialCirc['eol'] })}>
                      <option value="">–</option>{EOL_ROUTES.map((x) => <option key={x} value={x}>{x}</option>)}
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <select aria-label="Connection type" className={sel} value={r.data.connection ?? ''} onChange={(ev) => set(r.materialText, { connection: (ev.target.value || null) as MaterialCirc['connection'] })}>
                      <option value="">–</option>{CONNECTIONS.map((x) => <option key={x} value={x}>{CONNECTION_LABELS[x]}</option>)}
                    </select>
                  </td>
                  <td className="px-3 py-2"><input aria-label="Emission label" placeholder="e.g. EC1" className={cn(inputCls, 'h-7 w-24 text-xs')} value={r.data.emissionLabel ?? ''} onChange={(ev) => set(r.materialText, { emissionLabel: ev.target.value || null })} /></td>
                  <td className="px-3 py-2">
                    <select aria-label="Basis" className={sel} value={r.data.origin ?? ''} onChange={(ev) => set(r.materialText, { origin: (ev.target.value || null) as MaterialCirc['origin'] })}>
                      <option value="">–</option><option value="documented">documented</option><option value="assumption">assumption</option>
                    </select>
                    <input aria-label="Source" placeholder="source" className={cn(inputCls, 'mt-1 h-7 w-32 text-xs')} value={r.data.source ?? ''} onChange={(ev) => set(r.materialText, { source: ev.target.value || null })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Note>Mass from the bill of quantities (quantity × density). Service lives: RICS 2017. Connection types follow the {DISASSEMBLY_SOURCE}. Set “Basis” to documented only when an EPD, declaration or product sheet states the value.</Note>
      </section>

      <Details summary={`Waste and design for circularity: ${s.name}`}>
        <div className="space-y-4">
          <ScenarioPicker scenarios={scenarios} value={s.id} onChange={p.setEditId} />
          <FieldForm fields={[...TAXONOMY_FIELDS.filter((f) => ['tax.cdw_recovery', 'tax.waste_protocol', 'tax.design_circularity'].includes(f.key)), ...LEVELS_FIELDS.filter((f) => ['levels.cdw', 'levels.adaptability'].includes(f.key))]} {...e.v} />
        </div>
      </Details>
    </div>
  );
}
