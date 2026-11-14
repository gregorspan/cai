'use client';

import { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge, Banner, Details, StatTile, Td, Th } from '@/components/carbon/ui';
import { CumulativeChart, type CumulativeDatum, type CumulativeMarker } from '@/components/carbon/cumulative-chart';
import { fmtT } from '@/lib/format';
import {
  compareWholeLife,
  componentsFromResult,
  computeWholeLife,
  wholeLifeInputFromResult,
  type EnergyInput,
  type WholeLifeResult,
} from '@/lib/calc/wholelife';
import {
  ASSESSMENT_PERIODS,
  DEFAULT_PERIOD,
  END_USES,
  END_USE_LABELS,
  ENERGY_CARRIERS,
  MAX_PERIOD,
  SERVICE_LIFE_CATEGORIES,
  carrierDef,
  type EnergyCarrier,
  type EndUse,
} from '@/lib/calc/wholelife-config';
import type { WholeLifeVariantData } from '@/lib/wholelife/load';
import { cn } from '@/lib/utils';

type Overrides = Record<string, number | null>;
type Explanation = {
  explanation: string;
  main_contributors: string[];
  break_even: string;
  suggestions: string[];
  uncertainties: string[];
};

const signedT = (kg: number | null) => (kg === null ? '–' : `${kg > 0 ? '+' : ''}${fmtT(kg)}`);
const selectCls = 'h-9 rounded-md border bg-white px-2 text-sm';

export function WholeLifeClient({ projectId, variants }: { projectId: number; variants: WholeLifeVariantData[] }) {
  const [period, setPeriod] = useState<number>(DEFAULT_PERIOD);
  const [custom, setCustom] = useState('');
  const [aId, setAId] = useState(variants[0].id);
  const [bId, setBId] = useState(variants[1].id);
  const [energy, setEnergy] = useState<Record<number, EnergyInput[]>>(() => Object.fromEntries(variants.map((v) => [v.id, v.energy])));
  const [saved, setSaved] = useState<Record<number, string>>(() => Object.fromEntries(variants.map((v) => [v.id, JSON.stringify(v.energy)])));
  const [overrides, setOverrides] = useState<Overrides>({});
  const [inspectYear, setInspectYear] = useState<number | null>(null);

  // All numbers below come from lib/calc/wholelife.ts and recalculate on every change.
  const results = useMemo(
    () => variants.map((v) => computeWholeLife(wholeLifeInputFromResult({ ...v, energy: energy[v.id] ?? [] }, overrides), period)),
    [variants, energy, overrides, period],
  );
  const a = results.find((r) => r.id === aId)!;
  const b = results.find((r) => r.id === bId)!;
  const cmp = aId !== bId ? compareWholeLife(a, b) : null;
  const milestones = useMemo(
    () =>
      [...new Set([...ASSESSMENT_PERIODS, period])].sort((x, y) => x - y).map((n) => {
        const ra = computeWholeLife(wholeLifeInputFromResult({ ...variants.find((v) => v.id === aId)!, energy: energy[aId] ?? [] }, overrides), n);
        const rb = computeWholeLife(wholeLifeInputFromResult({ ...variants.find((v) => v.id === bId)!, energy: energy[bId] ?? [] }, overrides), n);
        return { n, c: aId !== bId ? compareWholeLife(ra, rb) : null };
      }),
    [variants, energy, overrides, period, aId, bId],
  );

  const chartData: CumulativeDatum[] = results[0].points.map((p, y) => ({
    year: p.year,
    ...Object.fromEntries(results.map((r) => [`v${r.id}`, r.points[y].total])),
  }));
  const markers: CumulativeMarker[] = [a, b].flatMap((r) =>
    r.events.map((e) => ({ year: e.year, seriesKey: `v${r.id}`, y: r.points[e.year].total, label: e.kind })),
  );
  // Pair first so they get the first two colours.
  const ordered = [a, b, ...results.filter((r) => r.id !== aId && r.id !== bId)].filter((r, i, all) => all.indexOf(r) === i);
  const year = Math.min(inspectYear ?? period, period);

  const categories = useMemo(() => {
    const comps = variants.flatMap((v) => componentsFromResult(v.result, {}).map((c) => ({ ...c, variant: v.name })));
    return SERVICE_LIFE_CATEGORIES.filter((cat) => comps.some((c) => c.categoryKey === cat.key)).map((cat) => ({
      cat,
      materials: [...new Set(comps.filter((c) => c.categoryKey === cat.key).map((c) => c.label))],
    }));
  }, [variants]);

  return (
    <div className="space-y-8">
      <section className="flex flex-wrap items-end gap-4 rounded-xl border bg-white p-4">
        <label className="text-sm text-gray-700">
          <span className="block text-xs font-medium text-gray-500">Compare</span>
          <select className={selectCls} value={aId} onChange={(e) => setAId(Number(e.target.value))}>
            {variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
        <label className="text-sm text-gray-700">
          <span className="block text-xs font-medium text-gray-500">with</span>
          <select className={selectCls} value={bId} onChange={(e) => setBId(Number(e.target.value))}>
            {variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
        <div>
          <span className="block text-xs font-medium text-gray-500">Study period</span>
          <div className="flex items-center gap-1">
            {ASSESSMENT_PERIODS.map((n) => (
              <Button key={n} size="sm" variant={period === n ? 'default' : 'outline'} onClick={() => { setPeriod(n); setCustom(''); }}>
                {n} yr
              </Button>
            ))}
            <Input
              aria-label="Custom study period in years"
              type="number"
              min={1}
              max={MAX_PERIOD}
              placeholder="custom"
              value={custom}
              onChange={(e) => {
                setCustom(e.target.value);
                const n = Math.floor(Number(e.target.value));
                if (n >= 1 && n <= MAX_PERIOD) setPeriod(n);
              }}
              className="w-24"
            />
          </div>
        </div>
      </section>

      {aId === bId && <Banner>Pick two different variants to compare them.</Banner>}

      {cmp && (
        <section className="space-y-4">
          <p className="text-lg text-gray-900">{cmp.summary}</p>
          {cmp.warnings.length > 0 && (
            <Banner>
              <ul className="space-y-0.5">{cmp.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </Banner>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile
              label={`Initial embodied, ${b.name} vs ${a.name}`}
              value={signedT(cmp.initialDiffKg)}
              unit="t CO₂e"
              hint={cmp.initialDiffPct === null ? undefined : `${cmp.initialDiffPct > 0 ? '+' : ''}${cmp.initialDiffPct.toFixed(0)}%`}
            />
            <StatTile label={`Operational per year, ${b.name} vs ${a.name}`} value={signedT(cmp.annualOperationalDiffKg)} unit="t CO₂e/yr" hint={cmp.annualOperationalDiffKg === null ? 'energy not entered for both' : undefined} />
            <StatTile
              label={`Saving after ${cmp.periodYears} years`}
              value={fmtT(cmp.savingsKg)}
              unit="t CO₂e"
              hint={cmp.lowerId === null ? 'tie' : `${cmp.savingsPct.toFixed(0)}% lower: ${cmp.lowerId === a.id ? a.name : b.name}`}
            />
            <StatTile
              label="Carbon break-even"
              value={cmp.breakEvenYear === null ? 'none' : `year ${cmp.breakEvenYear}`}
              hint={cmp.advantagePersists === null ? 'the curves never cross' : cmp.advantagePersists ? 'the advantage persists to the end' : `the curves cross ${cmp.crossings.length} times`}
            />
          </div>
        </section>
      )}

      <section className="rounded-xl border bg-white p-4">
        <h2 className="text-lg font-medium text-gray-900">Cumulative carbon</h2>
        <p className="text-xs text-gray-500">
          Each line is one variant. Dots mark replacements; dashed lines mark break-even years. Hover for the value in each year.
        </p>
        <CumulativeChart
          data={chartData}
          series={ordered.map((r) => ({ key: `v${r.id}`, name: r.name }))}
          crossings={cmp ? cmp.crossings.map((c) => c.year) : []}
          events={markers}
          selectedYear={inspectYear === null ? null : year}
        />
        {results.length > 4 && <p className="text-xs text-gray-500">The chart shows 4 variants: the two compared and the next ones in order.</p>}
        <Details summary="Inspect a year" className="mt-4">
          <label className="flex items-center gap-3 text-sm text-gray-700">
            Inspect year
            <input type="range" min={0} max={period} value={year} onChange={(e) => setInspectYear(Number(e.target.value))} className="w-64" />
            <span className="tabular-nums">{year}</span>
          </label>
          <YearTable a={a} b={b} year={year} />
        </Details>
      </section>





      <section>
        <h2 className="text-lg font-medium text-gray-900">Annual energy use <span className="text-sm font-normal text-gray-500">(delivered, kWh per year)</span></h2>
        <p className="text-xs text-gray-500">
          Enter an estimate per variant, e.g. from the energy certificate or a PHPP/EnergyPlus model. Without it, only materials and replacements are compared.
        </p>
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          {variants.map((v) => (
            <EnergyEditor
              key={v.id}
              variantName={v.name}
              variantId={v.id}
              rows={energy[v.id] ?? []}
              dirty={JSON.stringify(energy[v.id] ?? []) !== saved[v.id]}
              annualKg={results.find((r) => r.id === v.id)!.annualOperationalKg}
              onChange={(rows) => setEnergy((e) => ({ ...e, [v.id]: rows }))}
              onSaved={(rows) => {
                setEnergy((e) => ({ ...e, [v.id]: rows }));
                setSaved((s) => ({ ...s, [v.id]: JSON.stringify(rows) }));
              }}
            />
          ))}
        </div>
      </section>

      {cmp && (
        <Details summary="Results after 20, 30, 50 and 60 years, and what makes the difference">
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <h2 className="text-lg font-medium text-gray-900">After 20, 30, 50 and 60 years</h2>
            <p className="text-xs text-gray-500">Each row is its own study period, including end of life at its end.</p>
            <div className="mt-2 overflow-x-auto rounded-xl border bg-white">
              <table className="min-w-full divide-y">
                <thead className="bg-gray-50">
                  <tr><Th>Years</Th><Th className="text-right">{a.name} (t)</Th><Th className="text-right">{b.name} (t)</Th><Th>Lower</Th><Th className="text-right">Saving</Th></tr>
                </thead>
                <tbody className="divide-y">
                  {milestones.map(({ n, c }) => c && (
                    <tr key={n} className={cn(n === period && 'bg-blue-50/50')}>
                      <Td className="tabular-nums">{n}</Td>
                      <Td className="text-right tabular-nums">{fmtT(c.totalA)}</Td>
                      <Td className="text-right tabular-nums">{fmtT(c.totalB)}</Td>
                      <Td>{c.lowerId === null ? 'tie' : c.lowerId === a.id ? a.name : b.name}</Td>
                      <Td className="text-right tabular-nums">{fmtT(c.savingsKg)} t · {c.savingsPct.toFixed(0)}%</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <h2 className="text-lg font-medium text-gray-900">What makes the difference</h2>
            <p className="text-xs text-gray-500">Contributions after {cmp.periodYears} years, largest difference first.</p>
            <div className="mt-2 overflow-x-auto rounded-xl border bg-white">
              <table className="min-w-full divide-y">
                <thead className="bg-gray-50">
                  <tr><Th>Contribution</Th><Th className="text-right">{a.name} (t)</Th><Th className="text-right">{b.name} (t)</Th><Th className="text-right">Difference</Th></tr>
                </thead>
                <tbody className="divide-y">
                  {cmp.factors.map((f) => (
                    <tr key={f.key}>
                      <Td>{f.label}</Td>
                      <Td className="text-right tabular-nums">{fmtT(f.aKg)}</Td>
                      <Td className="text-right tabular-nums">{fmtT(f.bKg)}</Td>
                      <Td className="text-right tabular-nums">{signedT(f.diffKg)}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-1 text-xs text-gray-500">Module D: {a.name} {fmtT(a.moduleDKg)} t, {b.name} {fmtT(b.moduleDKg)} t (reported separately, never added).</p>
          </div>
        </div>
        </Details>
      )}

      <Details summary="Service lives and replacements">
        <p className="text-xs text-gray-500">
          Defaults from RICS (2017) Table 9. A component is replaced like-for-like at every end of its service life before the end of the study period.
          Changes here apply to all variants and are not saved.
        </p>
        <div className="mt-2 overflow-x-auto rounded-xl border bg-white">
          <table className="min-w-full divide-y">
            <thead className="bg-gray-50">
              <tr><Th>Category</Th><Th>Materials</Th><Th className="text-right">Default</Th><Th>Years used</Th><Th>Source</Th></tr>
            </thead>
            <tbody className="divide-y">
              {categories.map(({ cat, materials }) => {
                const has = Object.prototype.hasOwnProperty.call(overrides, cat.key);
                const used = has ? overrides[cat.key] : cat.years;
                return (
                  <tr key={cat.key}>
                    <Td className="font-medium">{cat.label}</Td>
                    <Td className="text-xs text-gray-600">{materials.join(', ')}</Td>
                    <Td className="text-right tabular-nums">{cat.years ?? 'whole period'}</Td>
                    <Td>
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          min={1}
                          max={MAX_PERIOD}
                          placeholder="never"
                          aria-label={`Service life for ${cat.label}`}
                          value={used ?? ''}
                          onChange={(e) => {
                            const n = Math.floor(Number(e.target.value));
                            setOverrides((o) => ({ ...o, [cat.key]: e.target.value === '' ? null : n >= 1 && n <= MAX_PERIOD ? n : (o[cat.key] ?? cat.years) }));
                          }}
                          className="w-24"
                        />
                        {has && <button className="text-xs text-blue-700 underline" onClick={() => setOverrides(({ [cat.key]: _drop, ...rest }) => rest)}>reset</button>}
                      </div>
                    </Td>
                    <Td className="max-w-xs text-xs text-gray-500">{cat.source}</Td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          {[a, b].filter((r, i, all) => all.indexOf(r) === i).map((r) => <EventList key={r.id} r={r} />)}
        </div>
      </Details>

      <Details summary="What is included in each total">
        <div className="grid gap-4 lg:grid-cols-2">
        {[a, b].filter((r, i, all) => all.indexOf(r) === i).map((r) => <ModuleList key={r.id} r={r} />)}
        </div>
      </Details>

      {cmp && <ExplainPanel projectId={projectId} aId={aId} bId={bId} period={period} overrides={overrides} unsaved={JSON.stringify(energy[aId] ?? []) !== saved[aId] || JSON.stringify(energy[bId] ?? []) !== saved[bId]} />}
    </div>
  );
}

function YearTable({ a, b, year }: { a: WholeLifeResult; b: WholeLifeResult; year: number }) {
  const pa = a.points[year];
  const pb = b.points[year];
  if (!pa || !pb) return null;
  const rows = [
    ['Initial embodied', pa.embodied, pb.embodied],
    ['Operational energy', pa.operational, pb.operational],
    ['Replacements', pa.replacement, pb.replacement],
    ['End of life', pa.endOfLife, pb.endOfLife],
    ['Cumulative total', pa.total, pb.total],
  ] as const;
  return (
    <div className="mt-2 overflow-x-auto rounded-lg border">
      <table className="min-w-full divide-y">
        <thead className="bg-gray-50">
          <tr><Th>Year {year}, cumulative</Th><Th className="text-right">{a.name} (t)</Th><Th className="text-right">{b.name} (t)</Th><Th className="text-right">Difference (t)</Th></tr>
        </thead>
        <tbody className="divide-y">
          {rows.map(([label, x, y]) => (
            <tr key={label} className={cn(label === 'Cumulative total' && 'font-medium')}>
              <Td>{label}</Td>
              <Td className="text-right tabular-nums">{fmtT(x)}</Td>
              <Td className="text-right tabular-nums">{fmtT(y)}</Td>
              <Td className="text-right tabular-nums">{signedT(y - x)}</Td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EnergyEditor({
  variantId,
  variantName,
  rows,
  dirty,
  annualKg,
  onChange,
  onSaved,
}: {
  variantId: number;
  variantName: string;
  rows: EnergyInput[];
  dirty: boolean;
  annualKg: number | null;
  onChange: (rows: EnergyInput[]) => void;
  onSaved: (rows: EnergyInput[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const update = (i: number, patch: Partial<EnergyInput>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  async function save() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/variants/${variantId}/energy`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        rows: rows.map((r) => ({ end_use: r.endUse, carrier: r.carrier, kwh_per_year: r.kwhPerYear, factor_kg_per_kwh: r.factorKgPerKwh ?? null })),
      }),
    });
    setBusy(false);
    if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? 'Could not save');
    onSaved((await res.json()).rows);
  }
  return (
    <div className="rounded-xl border bg-white p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-medium text-gray-900">{variantName}</h3>
        <span className="text-sm tabular-nums text-gray-700">{annualKg === null ? <Badge tone="amber">not entered</Badge> : `${fmtT(annualKg)} t CO₂e / year`}</span>
      </div>
      <div className="mt-2 space-y-2">
        {rows.map((r, i) => {
          const def = carrierDef(r.carrier)?.kgCo2ePerKwh ?? null;
          return (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <select aria-label="End use" className={selectCls} value={r.endUse} onChange={(e) => update(i, { endUse: e.target.value as EndUse })}>
                {END_USES.map((u) => <option key={u} value={u}>{END_USE_LABELS[u]}</option>)}
              </select>
              <select aria-label="Energy carrier" className={selectCls} value={r.carrier} onChange={(e) => update(i, { carrier: e.target.value as EnergyCarrier })}>
                {ENERGY_CARRIERS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
              <Input aria-label="kWh per year" type="number" min={0} step="any" value={r.kwhPerYear} onChange={(e) => update(i, { kwhPerYear: Math.max(0, Number(e.target.value) || 0) })} className="w-28" />
              <span className="text-xs text-gray-500">kWh/yr ×</span>
              <Input
                aria-label="Emission factor kg CO2e per kWh"
                type="number"
                min={0}
                step="any"
                placeholder={def === null ? 'required' : String(def)}
                value={r.factorKgPerKwh ?? ''}
                onChange={(e) => update(i, { factorKgPerKwh: e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0) })}
                className={cn('w-24', def === null && r.factorKgPerKwh == null && 'border-amber-400')}
              />
              <span className="text-xs text-gray-500" title={carrierDef(r.carrier)?.source}>kg/kWh</span>
              <button className="text-xs text-red-700 underline" onClick={() => onChange(rows.filter((_, j) => j !== i))}>remove</button>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => onChange([...rows, { endUse: 'heating', carrier: 'electricity', kwhPerYear: 0, factorKgPerKwh: null }])}>Add energy use</Button>
        {(dirty || busy) && <Button size="sm" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>}
        {error && <span className="text-xs text-red-700">{error}</span>}
      </div>
      {rows.length > 0 && <p className="mt-2 text-xs text-gray-500">Leave the factor empty to use the default (hover &ldquo;kg/kWh&rdquo; for its source).</p>}
    </div>
  );
}

function EventList({ r }: { r: WholeLifeResult }) {
  return (
    <div className="rounded-xl border bg-white p-4">
      <h3 className="font-medium text-gray-900">{r.name}: events in {r.periodYears} years</h3>
      {r.events.length === 0 ? (
        <p className="mt-1 text-sm text-gray-500">No replacements or end-of-life data in this period.</p>
      ) : (
        <ul className="mt-2 space-y-2 text-sm">
          {r.events.map((e) => (
            <li key={`${e.kind}${e.year}`}>
              <span className="font-medium">Year {e.year}</span> · {e.kind === 'replacement' ? 'replacement' : 'end of life (C1–C4)'} · {fmtT(e.kg)} t
              <div className="text-xs text-gray-500">{e.items.slice(0, 6).map((i) => `${i.label} ${fmtT(i.kg)} t`).join(' · ')}{e.items.length > 6 ? ` · +${e.items.length - 6} more` : ''}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ModuleList({ r }: { r: WholeLifeResult }) {
  const tone = { included: 'green', partial: 'amber', excluded: 'gray' } as const;
  return (
    <div className="rounded-xl border bg-white p-4">
      <h3 className="font-medium text-gray-900">{r.name}: what is included</h3>
      <ul className="mt-2 space-y-1 text-sm">
        {r.modules.map((m) => (
          <li key={m.module} className="flex gap-2">
            <span className="w-14 shrink-0 font-medium">{m.module}</span>
            <Badge tone={tone[m.status]}>{m.status}</Badge>
            <span className="text-gray-600">{m.label}: {m.note}</span>
          </li>
        ))}
      </ul>
      {r.missing.length > 0 && (
        <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <ul className="space-y-0.5">{r.missing.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

function ExplainPanel({ projectId, aId, bId, period, overrides, unsaved }: { projectId: number; aId: number; bId: number; period: number; overrides: Overrides; unsaved: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{ explanation: Explanation; unsupported_numbers: string[] } | null>(null);
  async function run() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/projects/${projectId}/whole-life/explain`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ a_id: aId, b_id: bId, period_years: period, service_life_overrides: overrides }),
    });
    setBusy(false);
    const body = await res.json().catch(() => null);
    if (!res.ok) return setError(body?.error ?? 'The explanation failed');
    setData(body);
  }
  const e = data?.explanation;
  return (
    <section className="rounded-xl border bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-medium text-gray-900"><Sparkles className="h-4 w-4 text-[#eda100]" aria-hidden />AI explanation</h2>
        <Button size="sm" onClick={run} disabled={busy || unsaved}>{busy ? 'Explaining…' : e ? 'Explain again' : 'Explain this comparison'}</Button>
      </div>
      <p className="text-xs text-gray-500">
        {unsaved ? 'Save the energy inputs first: the explanation uses the saved values. ' : ''}
        The AI receives only the calculated results above and explains them; it does not calculate.
      </p>
      {error && <Banner tone="red">{error}</Banner>}
      {e && (
        <div className="mt-3 space-y-3 text-sm text-gray-800">
          {data!.unsupported_numbers.length > 0 && (
            <Banner>The text contains numbers that are not in the calculated results ({data!.unsupported_numbers.join(', ')}); rely on the tables above.</Banner>
          )}
          <p>{e.explanation}</p>
          <p><b>Break-even:</b> {e.break_even}</p>
          <Block title="Main contributors" items={e.main_contributors} />
          <Block title="Worth evaluating" items={e.suggestions} />
          <Block title="Missing or uncertain inputs" items={e.uncertainties} />
        </div>
      )}
    </section>
  );
}

function Block({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h3 className="font-medium text-gray-900">{title}</h3>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">{items.map((i) => <li key={i}>{i}</li>)}</ul>
    </div>
  );
}
