'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge, Banner, Td, Th } from '@/components/carbon/ui';
import { cn } from '@/lib/utils';
import type { CoverageCell, ScenarioComparison } from '@/lib/certification/breeam/evaluate';
import type { Mat02Inventory, ResearchResult } from '@/lib/certification/breeam/mat02';
import { EFFICIENCY_PHASES, EPD_KINDS, type EfficiencyPhase, type EpdKind } from '@/lib/certification/breeam/types';
import type { PanelProps } from './breeam-issue';

const t = (kg: number | null | undefined) => (kg == null ? '—' : `${(kg / 1000).toLocaleString('en', { maximumFractionDigits: 1 })} t`);
const box = 'rounded-xl border bg-white p-4';
const inp = 'mt-0.5 block w-full rounded border px-2 py-1 text-sm';
const lbl = 'text-xs text-gray-600';

// ---------------------------------------------------------------------------
// Mat 01
// ---------------------------------------------------------------------------

const CELL: Record<CoverageCell['state'], string> = { full: 'bg-green-100 text-green-900', partial: 'bg-amber-100 text-amber-900', none: 'bg-red-50 text-red-800', empty: 'bg-gray-50 text-gray-400' };

type Mat01Facts = {
  coverage?: { rows: { tier: string; label: string; lines: number; cells: Record<string, CoverageCell> }[]; modules: { key: string; label: string; declared: number; lines: number; state: CoverageCell['state']; required: boolean }[] };
  totals?: { a1a3Kg: number; aToCKg: number; dKg: number; perGiaA1a3: number | null; perGiaAToC: number | null; normalisationBlocked: string | null };
  hotspots?: { lineItemId: number; description: string; material: string; a1a3Kg: number | null; aToCKg: number | null; share: number | null; epd: { productName: string; documentCode: string | null; sourceUrl: string | null } | null }[];
  summary?: string;
};

export function Mat01Panel({ ev, save, busy }: PanelProps) {
  const f = ev.facts as Mat01Facts;
  return (
    <div className="space-y-4">
      {f.coverage && (
        <div className={box}>
          <h3 className="font-medium text-gray-900">LCA coverage matrix</h3>
          <p className="text-xs text-gray-600">Counted lines per building part whose EPD declares the module. Missing modules are unknown, not zero. D is reported separately.</p>
          <div className="mt-2 overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead>
                <tr><Th>Building part</Th>{f.coverage.modules.map((m) => <Th key={m.key} className="text-center">{m.label}</Th>)}</tr>
              </thead>
              <tbody>
                {f.coverage.rows.map((r) => (
                  <tr key={r.tier}>
                    <Td className="max-w-xs">{r.label} <span className="text-gray-400">({r.lines})</span></Td>
                    {f.coverage!.modules.map((m) => {
                      const c = r.cells[m.key];
                      return <Td key={m.key} className={cn('text-center tabular-nums', CELL[c.state])}><span title={`${c.declared} of ${c.lines} lines declare ${m.label}`}>{c.declared}/{c.lines}</span></Td>;
                    })}
                  </tr>
                ))}
                <tr className="border-t font-medium">
                  <Td>All counted lines</Td>
                  {f.coverage.modules.map((m) => <Td key={m.key} className={cn('text-center tabular-nums', CELL[m.state])}>{m.declared}/{m.lines}</Td>)}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
      {f.totals && (
        <div className={cn(box, 'grid gap-2 sm:grid-cols-3')}>
          <div><p className="text-xs text-gray-500">A1–A3</p><p className="text-lg font-semibold tabular-nums">{t(f.totals.a1a3Kg)} CO₂e</p></div>
          <div><p className="text-xs text-gray-500">Declared A–C (D excluded)</p><p className="text-lg font-semibold tabular-nums">{t(f.totals.aToCKg)} CO₂e</p></div>
          <div>
            <p className="text-xs text-gray-500">Per m² GIA (A–C)</p>
            <p className="text-lg font-semibold tabular-nums">{f.totals.perGiaAToC != null ? `${f.totals.perGiaAToC.toFixed(0)} kg CO₂e/m²` : '—'}</p>
            {f.totals.normalisationBlocked && <p className="text-xs text-amber-700">Blocked: {f.totals.normalisationBlocked}</p>}
          </div>
          <p className="text-xs text-gray-500 sm:col-span-3">Module D: {t(f.totals.dKg)} CO₂e, reported separately and not subtracted.</p>
        </div>
      )}
      {f.hotspots && f.hotspots.length > 0 && (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="min-w-full divide-y text-sm">
            <thead><tr><Th>Hotspot</Th><Th className="text-right">A1–A3</Th><Th className="text-right">A–C</Th><Th className="text-right">Share</Th><Th>EPD</Th></tr></thead>
            <tbody className="divide-y">
              {f.hotspots.map((h) => (
                <tr key={h.lineItemId}>
                  <Td>{h.description}<p className="text-xs text-gray-500">{h.material}</p></Td>
                  <Td className="text-right tabular-nums">{t(h.a1a3Kg)}</Td>
                  <Td className="text-right tabular-nums">{t(h.aToCKg)}</Td>
                  <Td className="text-right tabular-nums">{h.share != null ? `${(h.share * 100).toFixed(0)}%` : '—'}</Td>
                  <Td className="text-xs">{h.epd ? (h.epd.sourceUrl ? <a className="text-blue-700 hover:underline" href={h.epd.sourceUrl} target="_blank" rel="noreferrer">{h.epd.productName}</a> : h.epd.productName) : '—'}{h.epd?.documentCode && <span className="block font-mono text-gray-400">{h.epd.documentCode}</span>}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Mat01Form save={save} busy={busy} input={(ev.facts.input as Record<string, unknown>) ?? {}} />
    </div>
  );
}

const s = (v: unknown) => (typeof v === 'string' ? v : '');
const o = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

function Mat01Form({ save, busy, input }: { save: PanelProps['save']; busy: boolean; input: Record<string, unknown> }) {
  const as = o(input.assumptions);
  const [f, setF] = useState({ scopeConfirmed: input.scopeConfirmed === true, lcaTool: s(input.lcaTool), lcaToolVersion: s(input.lcaToolVersion), otherIndicatorsReported: input.otherIndicatorsReported === true, a4: s(as.a4), a5: s(as.a5), b4: s(as.b4), c: s(as.c) });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value });
  const trimmed = (s: string) => (s.trim() ? { v: s.trim() } : null);
  return (
    <div className={box}>
      <h3 className="font-medium text-gray-900">Scope, tool and assumptions</h3>
      <div className="mt-2 grid gap-2 md:grid-cols-2">
        <label className="flex items-center gap-2 text-xs text-gray-700"><input type="checkbox" checked={f.scopeConfirmed} onChange={set('scopeConfirmed')} /> The model covers the whole building scope (confirmed by the team)</label>
        <label className="flex items-center gap-2 text-xs text-gray-700"><input type="checkbox" checked={f.otherIndicatorsReported} onChange={set('otherIndicatorsReported')} /> Other core indicators are reported from the LCA tool</label>
        <label className={lbl}>LCA tool<input className={inp} value={f.lcaTool} onChange={set('lcaTool')} maxLength={200} /></label>
        <label className={lbl}>Tool version<input className={inp} value={f.lcaToolVersion} onChange={set('lcaToolVersion')} maxLength={60} /></label>
        <label className={lbl}>Transport assumptions (A4)<textarea className={inp} rows={2} value={f.a4} onChange={set('a4')} /></label>
        <label className={lbl}>Construction assumptions (A5)<textarea className={inp} rows={2} value={f.a5} onChange={set('a5')} /></label>
        <label className={lbl}>Service lives / replacements (B4)<textarea className={inp} rows={2} value={f.b4} onChange={set('b4')} /></label>
        <label className={lbl}>End of life (C1–C4)<textarea className={inp} rows={2} value={f.c} onChange={set('c')} /></label>
      </div>
      <Button
        size="sm"
        className="mt-2"
        disabled={busy}
        onClick={() => {
          const assumptions = Object.fromEntries((['a4', 'a5', 'b4', 'c'] as const).flatMap((k) => (trimmed(f[k]) ? [[k, f[k].trim()]] : [])));
          save({
            scopeConfirmed: f.scopeConfirmed,
            otherIndicatorsReported: f.otherIndicatorsReported,
            ...(f.lcaTool.trim() ? { lcaTool: f.lcaTool.trim() } : {}),
            ...(f.lcaToolVersion.trim() ? { lcaToolVersion: f.lcaToolVersion.trim() } : {}),
            ...(Object.keys(assumptions).length ? { assumptions } : {}),
          });
        }}
      >
        Save Mat 01 inputs
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Mat 02
// ---------------------------------------------------------------------------

const KIND_LABEL: Record<EpdKind, string> = { product_specific: 'product-specific', manufacturer_average: 'manufacturer average', generic: 'generic / industry average' };

export function Mat02Panel({ ev, save, busy, researchMode, stage }: PanelProps) {
  const inv = ev.facts.inventory as Mat02Inventory | undefined;
  const research = ev.facts.research as ResearchResult | undefined;
  const [q, setQ] = useState('');
  const [edits, setEdits] = useState<Record<string, { kind?: EpdKind | null; category?: string | null; reviewed?: boolean; installed?: boolean }>>({});
  const rows = useMemo(() => (inv?.products ?? []).filter((p) => !q || `${p.productName} ${p.manufacturer ?? ''} ${p.documentCode ?? ''} ${p.category ?? ''}`.toLowerCase().includes(q.toLowerCase())), [inv, q]);
  if (!inv) return null;
  const edit = (id: number | null, patch: (typeof edits)[string]) => id != null && setEdits((e) => ({ ...e, [id]: { ...e[id], ...patch } }));
  const val = <K extends keyof (typeof edits)[string]>(id: number | null, k: K, fallback: (typeof edits)[string][K]) => (id != null && edits[id] && k in edits[id] ? edits[id][k] : fallback);
  return (
    <div className="space-y-4">
      <div className={box}>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 className="font-medium text-gray-900">EPD product coverage explorer</h3>
            <p className="text-xs text-gray-600">{ev.facts.guidance as string}</p>
          </div>
          <label className={lbl}>Search<input className={inp} value={q} onChange={(e) => setQ(e.target.value)} placeholder="product, manufacturer, EPD no." /></label>
        </div>
        {!inv.products.length ? <p className="mt-2 text-xs text-gray-500">No product with an EPD on the counted lines.</p> : (
          <div className="mt-2 overflow-x-auto">
            <table className="min-w-full divide-y text-xs">
              <thead>
                <tr><Th>Product / EPD</Th><Th>Operator · standard</Th><Th>Valid until</Th><Th>At spec.</Th><Th>EPD kind (team)</Th><Th>Category (team)</Th><Th>Reviewed</Th>{stage === 'POST_CONSTRUCTION' && <Th>Installed</Th>}<Th>Lines</Th><Th>Problems</Th></tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((p) => (
                  <tr key={p.key}>
                    <Td className="min-w-[12rem]">{p.sourceUrl ? <a className="text-blue-700 hover:underline" href={p.sourceUrl} target="_blank" rel="noreferrer">{p.productName}</a> : p.productName}<span className="block text-gray-500">{p.manufacturer ?? 'manufacturer unknown'}</span><span className="block font-mono text-gray-400">{p.documentCode ?? 'no EPD number'}</span></Td>
                    <Td>{p.programmeOperator ?? '—'}<span className="block text-gray-500">{p.standard ?? ''}</span></Td>
                    <Td className="whitespace-nowrap">{p.validUntil ?? '—'}</Td>
                    <Td><Badge tone={p.validityAtSpecification === 'valid' ? 'green' : p.validityAtSpecification === 'expired' ? 'red' : 'gray'}>{p.validityAtSpecification}</Badge></Td>
                    <Td>
                      <select aria-label={`EPD kind of ${p.productName}`} className="rounded border px-1 py-0.5" value={(val(p.epdId, 'kind', p.kind) as string) ?? ''} onChange={(e) => edit(p.epdId, { kind: (e.target.value || null) as EpdKind | null })}>
                        <option value="">—</option>
                        {EPD_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                      </select>
                    </Td>
                    <Td><input aria-label={`Category of ${p.productName}`} className="w-32 rounded border px-1 py-0.5" value={(val(p.epdId, 'category', p.category) as string) ?? ''} placeholder={p.suggestedCategory ?? 'e.g. concrete'} maxLength={80} onChange={(e) => edit(p.epdId, { category: e.target.value || null })} /></Td>
                    <Td className="text-center"><input type="checkbox" aria-label={`Classification of ${p.productName} reviewed`} checked={!!val(p.epdId, 'reviewed', p.reviewed)} onChange={(e) => edit(p.epdId, { reviewed: e.target.checked })} /></Td>
                    {stage === 'POST_CONSTRUCTION' && <Td className="text-center"><input type="checkbox" aria-label={`${p.productName} installed`} checked={!!val(p.epdId, 'installed', p.installed)} onChange={(e) => edit(p.epdId, { installed: e.target.checked })} /></Td>}
                    <Td className="tabular-nums">{p.lines.length}</Td>
                    <Td className="text-amber-800">{p.problems.join('; ') || '—'}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="mt-2 flex items-center gap-2">
          <Button size="sm" disabled={busy || !Object.keys(edits).length} onClick={async () => { await save({ classifications: edits }); setEdits({}); }}>Save classifications</Button>
          <span className="text-xs text-gray-500">{inv.withoutEpd.length} counted line(s) without an EPD · {inv.duplicates.length} duplicate EPD number(s)</span>
        </div>
      </div>
      {researchMode && research && (
        <div className="rounded-xl border-2 border-dashed border-purple-300 bg-purple-50 p-4 text-sm">
          <h3 className="font-medium text-purple-900">{research.label}</h3>
          <p className="text-xs text-purple-900">{research.caveat}</p>
          <p className="mt-2">Indicative reference EPD points (historical v7): <b className="tabular-nums">{research.indicativeReferencePoints}</b> of a historical threshold of {research.threshold} — {research.thresholdReached ? 'threshold reached in the research model' : 'below the research threshold'}.</p>
          {research.perCategory.length > 0 && <p className="text-xs">By category (capped): {research.perCategory.map((c) => `${c.category} ${c.capped}${c.raw > c.capped ? ` (raw ${c.raw})` : ''}`).join(' · ')}</p>}
          <details className="mt-1 text-xs"><summary className="cursor-pointer">Per product</summary>
            <ul className="list-disc pl-5">{research.perProduct.map((x) => <li key={x.key}>{x.productName}: {x.eligible ? `${x.points} (${x.kind})` : `not eligible — ${x.reasons.join(', ')}`}</li>)}</ul>
          </details>
        </div>
      )}
      {!researchMode && <p className="text-xs text-gray-500">The Mat 02 v7.0 research calculator is off. Turn on research mode in the context form to see it (unverified, never a credit).</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Mat 03
// ---------------------------------------------------------------------------

type Cert = { product: string; scheme: string; holder?: string; validUntil?: string; reference?: string };

export function Mat03Panel({ ev, save, busy }: PanelProps) {
  const f = ev.facts as { timberLines?: { lineItemId: number; text: string }[]; timberAttention?: 'high' | 'medium' | 'low'; certificates?: (Cert & { status: string })[]; scopeComplete?: boolean };
  const input = o(ev.facts.input);
  const p0 = o(input.procurementPlan);
  const [timberPresent, setTimberPresent] = useState(s(input.timberPresent));
  const [noTimberScopeConfirmed, setNoTimber] = useState(input.noTimberScopeConfirmed === true);
  const [plan, setPlan] = useState({ exists: p0.exists === true, stage: s(p0.stage), contractsReflect: p0.contractsReflect === true });
  const [certs, setCerts] = useState<Cert[]>((f.certificates ?? []).map(({ status: _s, ...c }) => ({ ...c, holder: c.holder ?? '', validUntil: c.validUntil ?? '', reference: c.reference ?? '' })));
  const tone = f.timberAttention === 'high' ? 'red' : f.timberAttention === 'medium' ? 'amber' : 'green';
  return (
    <div className="space-y-4">
      <Banner tone={tone}>
        <b>Timber legality ({f.timberAttention ?? 'unknown'} attention).</b> {f.timberLines?.length ? `${f.timberLines.length} line(s) look like timber, e.g. ${f.timberLines.slice(0, 3).map((x) => `“${x.text}”`).join(', ')}.` : 'No timber detected in the counted lines.'} An EPD is not proof of legal sourcing.
      </Banner>
      <div className={cn(box, 'grid gap-2 md:grid-cols-2')}>
        <h3 className="font-medium text-gray-900 md:col-span-2">Timber and procurement plan</h3>
        <label className={lbl}>Is timber used anywhere (incl. temporary works, formwork)?
          <select className={inp} value={timberPresent} onChange={(e) => setTimberPresent(e.target.value)}>
            <option value="">—</option><option value="yes">yes</option><option value="no">no</option><option value="unknown">unknown</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-xs text-gray-700"><input type="checkbox" checked={noTimberScopeConfirmed} onChange={(e) => setNoTimber(e.target.checked)} /> We checked the full scope, including temporary timber</label>
        <label className="flex items-center gap-2 text-xs text-gray-700"><input type="checkbox" checked={plan.exists} onChange={(e) => setPlan({ ...plan, exists: e.target.checked })} /> A sustainable procurement plan exists</label>
        <label className={lbl}>By which stage did it exist?<input className={inp} value={plan.stage} maxLength={100} onChange={(e) => setPlan({ ...plan, stage: e.target.value })} placeholder="e.g. concept design" /></label>
        <label className="flex items-center gap-2 text-xs text-gray-700"><input type="checkbox" checked={plan.contractsReflect} onChange={(e) => setPlan({ ...plan, contractsReflect: e.target.checked })} /> Contracts / tender documents reflect the plan</label>
      </div>
      <div className={box}>
        <h3 className="font-medium text-gray-900">Responsible-sourcing certificate inventory</h3>
        <p className="text-xs text-gray-600">Without an uploaded certificate document an entry is a user declaration only. Scheme recognition requires current GN18 and an assessor.</p>
        <table className="mt-2 min-w-full text-xs">
          <thead><tr><Th>Product / material</Th><Th>Scheme</Th><Th>Certificate holder</Th><Th>Valid until</Th><Th>Certificate no.</Th><Th>Status</Th><Th /></tr></thead>
          <tbody>
            {certs.map((c, i) => (
              <tr key={i}>
                {(['product', 'scheme', 'holder', 'validUntil', 'reference'] as const).map((k) => (
                  <Td key={k}><input aria-label={k} className="w-full rounded border px-1 py-0.5" value={c[k] ?? ''} maxLength={200} onChange={(e) => setCerts(certs.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} /></Td>
                ))}
                <Td className="text-gray-500">{f.certificates?.[i]?.status ?? 'unsaved'}</Td>
                <Td><button className="text-red-700 hover:underline" onClick={() => setCerts(certs.filter((_, j) => j !== i))}>remove</button></Td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="mt-1 text-xs text-blue-700 hover:underline" onClick={() => setCerts([...certs, { product: '', scheme: '', holder: '', validUntil: '', reference: '' }])}>+ add certificate</button>
      </div>
      <Button
        size="sm"
        disabled={busy}
        onClick={() =>
          save({
            ...(timberPresent ? { timberPresent } : {}),
            noTimberScopeConfirmed,
            procurementPlan: { exists: plan.exists, contractsReflect: plan.contractsReflect, ...(plan.stage.trim() ? { stage: plan.stage.trim() } : {}) },
            certificates: certs.filter((c) => c.product.trim() || c.scheme.trim()),
          })
        }
      >
        Save Mat 03 inputs
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Mat 04
// ---------------------------------------------------------------------------

export function Mat04Panel({ ev, save, busy }: PanelProps) {
  const initial = (ev.facts.zones as { zone: string; risk: string; protection: string }[] | undefined) ?? [];
  const [zones, setZones] = useState(initial.length ? initial : [{ zone: '', risk: '', protection: '' }]);
  const [decision, setDecision] = useState(s(o(ev.facts.input).reviewerDecision));
  return (
    <div className={box}>
      <h3 className="font-medium text-gray-900">Durability checklist</h3>
      <p className="text-xs text-gray-600">Vulnerable zones (vehicles, trolleys, deliveries, high traffic, misuse, exposure) and the protective design for each. Upload drawings or photos as evidence below.</p>
      <table className="mt-2 min-w-full text-xs">
        <thead><tr><Th>Zone</Th><Th>Risk</Th><Th>Protective measure</Th><Th /></tr></thead>
        <tbody>
          {zones.map((z, i) => (
            <tr key={i}>
              {(['zone', 'risk', 'protection'] as const).map((k) => (
                <Td key={k}><input aria-label={k} className="w-full rounded border px-1 py-0.5" value={z[k]} maxLength={k === 'protection' ? 1000 : 300} onChange={(e) => setZones(zones.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} placeholder={k === 'zone' ? 'e.g. loading bay' : k === 'risk' ? 'e.g. vehicle impact' : 'e.g. steel bollards, kerb'} /></Td>
              ))}
              <Td><button className="text-red-700 hover:underline" onClick={() => setZones(zones.filter((_, j) => j !== i))}>remove</button></Td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="mt-1 text-xs text-blue-700 hover:underline" onClick={() => setZones([...zones, { zone: '', risk: '', protection: '' }])}>+ add zone</button>
      <label className={cn(lbl, 'mt-2 block')}>Reviewer decision (architect / expert)<textarea className={inp} rows={2} maxLength={2000} value={decision} onChange={(e) => setDecision(e.target.value)} /></label>
      <Button size="sm" className="mt-2" disabled={busy} onClick={() => save({ zones: zones.filter((z) => z.zone.trim()), ...(decision.trim() ? { reviewerDecision: decision.trim() } : {}) })}>Save Mat 04 inputs</Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Mat 05
// ---------------------------------------------------------------------------

type PhaseRow = { phase: EfficiencyPhase; label: string; objectives: string | null; options: string | null; decisions: string | null; results: string | null; documented: boolean };

export function Mat05Panel({ ev, save, busy }: PanelProps) {
  const rows = (ev.facts.phases as PhaseRow[] | undefined) ?? [];
  const cmp = ev.facts.comparison as ScenarioComparison | null | undefined;
  const [phases, setPhases] = useState<Record<string, Record<string, string>>>(Object.fromEntries(rows.map((r) => [r.phase, { objectives: r.objectives ?? '', options: r.options ?? '', decisions: r.decisions ?? '', results: r.results ?? '' }])));
  const input = o(ev.facts.input);
  const [flags, setFlags] = useState({ structuralChange: input.structuralChange === true, engineerApproved: input.engineerApproved === true, functionalEquivalenceConfirmed: input.functionalEquivalenceConfirmed === true });
  return (
    <div className="space-y-4">
      {ev.facts.note ? <Banner tone="amber">{ev.facts.note as string}</Banner> : null}
      {cmp && (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="min-w-full divide-y text-sm">
            <thead><tr><Th>Variant</Th><Th className="text-right">Mass (known)</Th><Th className="text-right">A1–A3</Th><Th className="text-right">Declared A–C</Th></tr></thead>
            <tbody className="divide-y">
              {[cmp.base, cmp.design].map((v) => (
                <tr key={v.variantId}><Td>{v.variantName}</Td><Td className="text-right tabular-nums">{t(v.massKg)}{v.massUnknownLines ? <span className="text-xs text-amber-700"> (+{v.massUnknownLines} unknown)</span> : null}</Td><Td className="text-right tabular-nums">{t(v.a1a3Kg)}</Td><Td className="text-right tabular-nums">{t(v.aToCKg)}</Td></tr>
              ))}
              <tr className="font-medium"><Td>Change</Td><Td className="text-right tabular-nums">{t(cmp.deltaMassKg)}</Td><Td className="text-right tabular-nums">{t(cmp.deltaA1a3Kg)}</Td><Td className="text-right tabular-nums">{t(cmp.deltaAToCKg)}</Td></tr>
            </tbody>
          </table>
          {!cmp.comparable && <p className="p-3 text-xs text-amber-800">Not directly comparable: {cmp.issues.join(' ')}</p>}
        </div>
      )}
      <div className={box}>
        <h3 className="font-medium text-gray-900">Material efficiency timeline</h3>
        <p className="text-xs text-gray-600">For each phase: objectives, options investigated, decisions and results. Upload meeting notes, take-offs or drawings as evidence below.</p>
        <div className="mt-2 space-y-3">
          {rows.map((r) => (
            <fieldset key={r.phase} className="rounded border p-3">
              <legend className="px-1 text-xs font-medium text-gray-800">{r.label} {r.documented ? <Badge tone="green">documented</Badge> : <Badge tone="amber">incomplete</Badge>}</legend>
              <div className="grid gap-2 md:grid-cols-4">
                {(['objectives', 'options', 'decisions', 'results'] as const).map((k) => (
                  <label key={k} className={lbl}>{k}<textarea className={inp} rows={2} maxLength={4000} value={phases[r.phase]?.[k] ?? ''} onChange={(e) => setPhases({ ...phases, [r.phase]: { ...phases[r.phase], [k]: e.target.value } })} /></label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-4 text-xs text-gray-700">
          <label className="flex items-center gap-2"><input type="checkbox" checked={flags.functionalEquivalenceConfirmed} onChange={(e) => setFlags({ ...flags, functionalEquivalenceConfirmed: e.target.checked })} /> Compared variants are functionally equivalent</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={flags.structuralChange} onChange={(e) => setFlags({ ...flags, structuralChange: e.target.checked })} /> The option changes structural material</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={flags.engineerApproved} onChange={(e) => setFlags({ ...flags, engineerApproved: e.target.checked })} /> A qualified structural engineer approved it</label>
        </div>
        <Button
          size="sm"
          className="mt-2"
          disabled={busy}
          onClick={() =>
            save({
              phases: Object.fromEntries(EFFICIENCY_PHASES.map((ph) => [ph, Object.fromEntries(Object.entries(phases[ph] ?? {}).map(([k, v]) => [k, v.trim()]))])),
              ...flags,
            })
          }
        >
          Save Mat 05 inputs
        </Button>
      </div>
    </div>
  );
}
