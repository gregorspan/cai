'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge, StatusChip, Td, Th } from '@/components/carbon/ui';
import { Provenance, type ProvenanceInfo } from '@/components/carbon/provenance';
import { fmtNum } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Term } from '@/components/carbon/term';
import { QuantitySourceBadge } from '@/components/carbon/quantity-source-badge';
import type { QuantitySource } from '@/lib/import/quantity-source';

/** One layer of a line item (issue #2). Unconfirmed layers are a proposed split waiting for the user. */
export type MaterialLayerRow = {
  id: number;
  index: number;
  material: string;
  thicknessM: number | null;
  quantity: number;
  unit: string;
  source: QuantitySource;
  confirmed: boolean;
  status: string | null;
  confidence: number | null;
  reasoning: string | null;
  epd: { name: string; url: string | null; declared: string } | null;
  conversion: string | null;
  a1a3: number | null;
  included: boolean;
  exclusionReason: string | null;
};

export type MaterialRow = {
  /** confirmed layers: the line is calculated per layer; unconfirmed: a proposed split */
  layers: MaterialLayerRow[];
  /** the row reads like a build-up ("AB 20 cm + EPS 15 cm") and can be split into layers */
  canSplit: boolean;
  lineItemId: number;
  rowIndex: number;
  code: string | null;
  description: string;
  material: string;
  quantity: number;
  unit: string;
  quantitySource: QuantitySource;
  status: string | null;
  confidence: number | null;
  reasoning: string | null;
  epd: { id: number; name: string; manufacturer: string | null; url: string | null; code: string | null; flags: string[]; validUntil: string | null; scheme: string | null; standard: string | null; source: string; declared: string; confirmed: boolean; page: number | null } | null;
  conversion: string | null;
  factor: number | null;
  a1a3: number | null;
  provenance: ProvenanceInfo | null;
  included: boolean;
  exclusionReason: string | null;
  declaredStages: string[];
  /** "biogenic data not available (…)": the EPD has no usable GWP split, GWP-total is used either way */
  biogenicNote: string | null;
};

type SearchItem = { source: 'quarry' | 'soda4lca' | 'cache'; epd_source?: string; id: number | string; epdId?: number; name: string; manufacturer: string | null; declared_unit: string | null; stages: string[]; a1a3_gwp: number | null; valid_until: string | null; scheme?: string | null; standard?: string | null; quality_flags: string[] };

/** Where an EPD's values come from, shown as a badge wherever EPDs are listed. */
const SOURCE_LABEL: Record<string, string> = { quarry: 'Quarry', soda4lca: 'soda4LCA', pdf: 'PDF', fallback: 'fallback', cache: 'cache' };
const SOURCE_HELP: Record<string, string> = {
  quarry: 'From Quarry, the EPD database used first.',
  soda4lca: 'From a soda4LCA EPD node (e.g. ÖKOBAUDAT), used when Quarry is offline or has no match.',
  pdf: 'Read from an uploaded EPD PDF and confirmed by a person.',
  fallback: 'Fallback value.',
  cache: 'Stored earlier in this app; used because Quarry is offline.',
};

function SourceBadge({ source, cached }: { source: string; cached?: boolean }) {
  return (
    <Badge tone="blue" title={`${SOURCE_HELP[source] ?? source}${cached ? ' Loaded from the local EPD cache.' : ''}`}>
      {SOURCE_LABEL[source] ?? source}
      {cached ? ' · cached' : ''}
    </Badge>
  );
}

/** What each data-quality flag means, shown on hover. */
const FLAG_HELP: Record<string, string> = {
  expired: 'The EPD is past its validity date. Consider a newer one.',
  validity_unknown: 'The EPD does not state how long it is valid.',
  registry_document_disagree: 'The database and the PDF document give different values; the document value is used.',
  registry_values_only: 'Values come from the database entry, not checked against the PDF.',
  density_implausible: 'The EPD states an unrealistic density, so it was not used for unit conversion.',
  scenario_choice: 'The EPD gives several end-of-life scenarios; the most conservative one was used.',
  a1a3_summed: 'The EPD lists A1, A2 and A3 separately; they were added up.',
  link_average: 'An industry-average EPD, not a specific manufacturer\'s product.',
  link_reference_product: 'The EPD is for a similar reference product.',
  link_unconfirmed: 'The link between product and document is not confirmed by the database.',
  pdf_extracted: 'Values were read from an uploaded PDF and confirmed by a person.',
  no_a1a3: 'The EPD has no product-stage (A1–A3) value.',
  gwp_implausible: 'The value looks unrealistic for this kind of material; please check it.',
  generic_dataset: 'A generic dataset, not a specific manufacturer\'s product.',
  representative_dataset: 'A representative dataset for a product group.',
  en15804_a1: 'Older EN 15804+A1 EPD: a single GWP value with no fossil/biogenic split, used as GWP-total. Prefer an EN 15804+A2 EPD.',
  declared_unit_unsupported: 'The declared unit could not be read; quantities cannot be converted.',
  parse_errors: 'Some values in the source could not be read.',
  gwp_split_inconsistent: 'The fossil, biogenic and land-use parts do not fit GWP-total (they do not add up, or land use outweighs fossil). GWP-total is still used; check the split before relying on it.',
  no_gwp_split: 'GWP-total is not split into fossil, biogenic and land-use parts, so biogenic carbon cannot be shown separately.',
};

const FLAG_LABEL: Record<string, string> = {
  expired: 'expired',
  validity_unknown: 'validity unknown',
  registry_document_disagree: 'registry ≠ document',
  registry_values_only: 'registry values',
  density_implausible: 'density ignored',
  scenario_choice: 'scenario chosen',
  a1a3_summed: 'A1-A3 summed',
  link_average: 'average EPD',
  link_reference_product: 'reference product',
  link_unconfirmed: 'link unconfirmed',
  pdf_extracted: 'from PDF',
  no_a1a3: 'no A1-A3',
  gwp_implausible: 'implausible GWP',
  generic_dataset: 'generic dataset',
  representative_dataset: 'representative',
  en15804_a1: 'EN 15804+A1',
  declared_unit_unsupported: 'unit unknown',
  parse_errors: 'parse errors',
  no_gwp_split: 'no GWP split',
  gwp_split_inconsistent: 'GWP split suspect',
};

/** Warnings shown in red: the EPD should not be relied on without checking. */
const RED_FLAGS = new Set(['expired', 'no_a1a3', 'en15804_a1']);

/** `readOnly`: older model versions show their matches without edit actions. */
export function MaterialsTable({ rows, variantId, readOnly = false }: { rows: MaterialRow[]; variantId: number; readOnly?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState<{ id: number; mode: 'search' | 'pdf' } | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'excluded' | 'review'>('all');

  async function act(lineItemId: number, body: object, endpoint: 'match' | 'layers' = 'match') {
    setBusy(lineItemId);
    setError(null);
    const res = await fetch(`/api/line-items/${lineItemId}/${endpoint}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const out = await res.json();
    if (res.ok && out.needsMatching) {
      // Layers (or an un-split row) need EPDs: run the matcher for this variant until it is done.
      for (let i = 0; i < 50; i++) {
        const r = await fetch(`/api/variants/${variantId}/match-batch`, { method: 'POST' });
        const b = await r.json().catch(() => ({}));
        if (!r.ok || b.done || b.status === 'error') {
          if (!r.ok || b.status === 'error') setError(b.error ?? 'Matching the layers failed; resume it on the project page.');
          break;
        }
      }
    }
    setBusy(null);
    if (!res.ok) return setError(out.error ?? 'Failed');
    setOpen(null);
    router.refresh();
  }
  const layerAct = (lineItemId: number, body: object) => act(lineItemId, body, 'layers');

  const shown = rows.filter((r) => (filter === 'all' ? true : filter === 'excluded' ? !r.included : r.status === 'needs_review'));

  return (
    <section className="space-y-3">
      <p className="text-xs text-gray-500">
        Lines marked <i>auto-matched</i> or <i>confirmed</i> are counted in the total. Rows with an amber background are not counted yet: <b>Confirm</b> the suggested EPD if it fits the material, or use{' '}
        <b>Change EPD</b> to pick another one. Hover a status, flag or kg value for details.
      </p>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {(['all', 'excluded', 'review'] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`rounded-full px-3 py-1 ${filter === f ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-700'}`}>
            {f === 'all' ? `All (${rows.length})` : f === 'excluded' ? `Excluded (${rows.filter((r) => !r.included).length})` : `Needs review (${rows.filter((r) => r.status === 'needs_review').length})`}
          </button>
        ))}
        {error && <span className="text-red-600">{error}</span>}
      </div>
      <div className="overflow-x-auto rounded-xl border bg-white">
        <table className="min-w-full divide-y">
          <thead className="bg-gray-50">
            <tr><Th>Row</Th><Th><Term k="lineItem" /></Th><Th className="text-right">Qty</Th><Th>Match</Th><Th><Term k="epd" /></Th><Th><Term k="conversion" /></Th><Th className="text-right"><Term k="a1a3" align="right" /> kg CO₂e</Th><Th>Actions</Th></tr>
          </thead>
          <tbody className="divide-y">
            {shown.map((r) => (
              <FragmentRow key={r.lineItemId} r={r} readOnly={readOnly} busy={busy === r.lineItemId} open={open?.id === r.lineItemId ? open.mode : null} setOpen={(mode) => setOpen(mode ? { id: r.lineItemId, mode } : null)} act={act} layerAct={layerAct} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function FragmentRow({ r, readOnly, busy, open, setOpen, act, layerAct }: { r: MaterialRow; readOnly: boolean; busy: boolean; open: 'search' | 'pdf' | null; setOpen: (m: 'search' | 'pdf' | null) => void; act: (id: number, body: object) => Promise<void>; layerAct: (id: number, body: object) => Promise<void> }) {
  const confirmedLayers = r.layers.filter((l) => l.confirmed);
  const proposed = r.layers.filter((l) => !l.confirmed);
  const layered = confirmedLayers.length > 0;
  return (
    <>
      <tr id={`line-${r.lineItemId}`} className={cn('scroll-mt-4 target:bg-blue-50', r.included ? '' : 'bg-amber-50/40')}>
        <Td className="tabular-nums text-gray-500">{r.rowIndex}<div className="text-[10px]">{r.code}</div></Td>
        <Td><div className="font-medium">{r.material}</div><div className="max-w-xs text-xs text-gray-500">{r.description}</div></Td>
        <Td className="text-right tabular-nums whitespace-nowrap">{fmtNum(r.quantity)} {r.unit}<div className="mt-0.5"><QuantitySourceBadge source={r.quantitySource} /></div></Td>
        <Td>
          <StatusChip status={r.status} />
          {r.confidence !== null && r.status !== 'confirmed' && <div className="mt-0.5 text-xs text-gray-500" title="How sure the AI is that this EPD fits. Below 70 % it needs review.">{(r.confidence * 100).toFixed(0)}% sure</div>}
        </Td>
        <Td className="max-w-xs text-xs">
          {r.epd ? (
            <>
              {r.epd.url ? <a href={r.epd.url} target="_blank" rel="noreferrer" className="font-medium text-blue-700 hover:underline">{r.epd.name}</a> : <span className="font-medium">{r.epd.name}</span>}
              <div className="text-gray-500">{r.epd.manufacturer}{r.epd.code ? ` · ${r.epd.code}` : ''} · per {r.epd.declared}{r.epd.validUntil ? ` · valid until ${r.epd.validUntil}` : ''}{r.epd.page ? ` · p. ${r.epd.page}` : ''}</div>
              {(r.epd.scheme || r.epd.standard) && <div className="text-gray-500">{[r.epd.scheme, r.epd.standard].filter(Boolean).join(' · ')}</div>}
              <div className="mt-0.5 flex flex-wrap gap-1">
                <SourceBadge source={r.epd.source} />
                {r.epd.flags.map((f) => <Badge key={f} title={FLAG_HELP[f]} tone={RED_FLAGS.has(f) ? 'red' : 'amber'}>{FLAG_LABEL[f] ?? f}</Badge>)}
                {r.declaredStages.length > 0 && <Badge title="Life-cycle stages this EPD declares values for">{r.declaredStages.join(' ')}</Badge>}
                {r.biogenicNote && <Badge title={`${r.biogenicNote}. The "Include biogenic carbon" toggle does not change this line.`}>biogenic data not available</Badge>}
              </div>
              {r.reasoning && <div className="mt-0.5 italic text-gray-500">{r.reasoning}</div>}
            </>
          ) : layered ? (
            <span className="text-gray-500">Matched per layer ({confirmedLayers.length} layers, see below){r.biogenicNote && <span className="block text-gray-400">{r.biogenicNote}</span>}</span>
          ) : (
            <span className="text-gray-400">{r.reasoning ?? '–'}</span>
          )}
        </Td>
        <Td className="max-w-[220px] text-xs text-gray-600">{r.conversion ?? '–'}</Td>
        <Td className="text-right">
          {r.included && r.provenance && r.a1a3 !== null ? (
            <Provenance value={r.a1a3} info={r.provenance} />
          ) : r.included && layered && r.a1a3 !== null ? (
            <span className="tabular-nums" title="Sum of the layers below">{fmtNum(r.a1a3, 0)}</span>
          ) : (
            <span className="text-xs text-amber-700">{r.exclusionReason}</span>
          )}
        </Td>
        <Td className="whitespace-nowrap">
          {readOnly ? <span className="text-xs text-gray-400">read-only</span> : layered ? <div className="flex flex-col gap-1">
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => layerAct(r.lineItemId, { action: 'discard' })} title="Remove the layers and calculate the row as one material again">Remove layers</Button>
          </div> : <div className="flex flex-col gap-1">
            {r.canSplit && !proposed.length && <Button size="sm" variant="outline" disabled={busy} onClick={() => layerAct(r.lineItemId, { action: 'propose' })} title="The AI proposes the layers; quantities are computed from the thicknesses in the row. Nothing changes until you confirm.">{busy ? 'Splitting…' : 'Split into layers'}</Button>}
            {r.epd && r.status !== 'confirmed' && <Button size="sm" variant="outline" disabled={busy} onClick={() => act(r.lineItemId, { action: 'confirm' })}>Confirm</Button>}
            {r.status !== 'rejected' && r.epd && <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(r.lineItemId, { action: 'reject' })}>Reject</Button>}
            <Button size="sm" variant="ghost" onClick={() => setOpen(open === 'search' ? null : 'search')}>Change EPD</Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(open === 'pdf' ? null : 'pdf')}>Upload EPD PDF</Button>
          </div>}
        </Td>
      </tr>
      {proposed.length > 0 && !layered && (
        <tr>
          <td colSpan={8} className="bg-blue-50/50 px-4 py-3 text-xs">
            <p className="mb-1 font-medium">Proposed split into layers (not used until you confirm):</p>
            <LayerTable layers={proposed} />
            {!readOnly && (
              <div className="mt-2 flex gap-2">
                <Button size="sm" disabled={busy} onClick={() => layerAct(r.lineItemId, { action: 'confirm' })}>Layers are correct, use them</Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => layerAct(r.lineItemId, { action: 'discard' })}>Discard</Button>
              </div>
            )}
          </td>
        </tr>
      )}
      {layered && (
        <tr>
          <td colSpan={8} className="bg-gray-50/60 px-4 py-2 text-xs">
            <LayerTable layers={confirmedLayers} actions={readOnly ? undefined : (l) => (
              <>
                {l.epd && l.status !== 'confirmed' && <Button size="sm" variant="outline" disabled={busy} onClick={() => layerAct(r.lineItemId, { action: 'confirm_match', layerId: l.id })}>Confirm</Button>}
                {l.epd && l.status !== 'rejected' && <Button size="sm" variant="ghost" disabled={busy} onClick={() => layerAct(r.lineItemId, { action: 'reject_match', layerId: l.id })}>Reject</Button>}
              </>
            )} />
          </td>
        </tr>
      )}
      {open && !readOnly && (
        <tr>
          <td colSpan={8} className="bg-gray-50 px-4 py-3">
            {open === 'search' ? <EpdSearch onPick={(item) => act(r.lineItemId, item.source === 'quarry' ? { action: 'choose_quarry', quarryProductId: Number(item.id) } : item.source === 'soda4lca' ? { action: 'choose_soda4lca', externalId: String(item.id) } : { action: 'choose_epd', epdId: item.epdId })} initial={r.material} /> : <PdfUpload lineItemId={r.lineItemId} onConfirm={(epdId) => act(r.lineItemId, { action: 'choose_epd', epdId })} />}
          </td>
        </tr>
      )}
    </>
  );
}

function LayerTable({ layers, actions }: { layers: MaterialLayerRow[]; actions?: (l: MaterialLayerRow) => React.ReactNode }) {
  return (
    <table className="w-full">
      <thead className="text-left text-gray-500">
        <tr><th className="px-2 font-normal">Layer</th><th className="px-2 font-normal">Material</th><th className="px-2 text-right font-normal">Thickness</th><th className="px-2 text-right font-normal">Qty</th><th className="px-2 font-normal">EPD</th><th className="px-2 text-right font-normal">A1–A3 kg CO₂e</th>{actions && <th />}</tr>
      </thead>
      <tbody>
        {layers.map((l) => (
          <tr key={l.id} className={l.confirmed && !l.included ? 'bg-amber-50/60' : ''}>
            <td className="px-2 tabular-nums text-gray-500">{l.index}</td>
            <td className="px-2">{l.material}</td>
            <td className="px-2 text-right tabular-nums">{l.thicknessM !== null ? `${fmtNum(l.thicknessM * 100, 1)} cm` : '–'}</td>
            <td className="px-2 text-right tabular-nums whitespace-nowrap">{fmtNum(l.quantity)} {l.unit} <QuantitySourceBadge source={l.source} /></td>
            <td className="px-2">
              {l.confirmed ? (
                <>
                  <StatusChip status={l.status} />{' '}
                  {l.epd ? (l.epd.url ? <a href={l.epd.url} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">{l.epd.name}</a> : l.epd.name) : <span className="text-gray-400">{l.reasoning ?? 'not matched yet'}</span>}
                  {l.epd && <span className="text-gray-500"> · per {l.epd.declared}</span>}
                  {l.conversion && <div className="text-gray-500">{l.conversion}</div>}
                </>
              ) : '–'}
            </td>
            <td className="px-2 text-right tabular-nums">{l.confirmed ? (l.included ? fmtNum(l.a1a3, 0) : <span className="text-amber-700">{l.exclusionReason}</span>) : '–'}</td>
            {actions && <td className="px-2 whitespace-nowrap">{actions(l)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function EpdSearch({ onPick, initial }: { onPick: (item: SearchItem) => void; initial: string }) {
  const [q, setQ] = useState(initial);
  const [items, setItems] = useState<SearchItem[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [fallback, setFallback] = useState<'soda4lca' | 'cache' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function search(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/quarry/search?q=${encodeURIComponent(q)}`);
    const body = await res.json();
    setBusy(false);
    if (!res.ok) return setError(body.error);
    setItems(body.items);
    setOffline(body.offline);
    setFallback(body.fallback ?? null);
  }
  return (
    <div className="space-y-2">
      <form onSubmit={search} className="flex gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the EPD database (any language), e.g. Transportbeton C25/30" aria-label="Search EPDs" />
        <Button type="submit" disabled={busy}>{busy ? 'Searching…' : 'Search'}</Button>
      </form>
      {offline && <p className="text-xs text-amber-700">{fallback === 'soda4lca' ? 'Quarry offline, showing soda4LCA results.' : 'Quarry offline, using cached data.'}</p>}
      {!offline && fallback === 'soda4lca' && <p className="text-xs text-gray-500">No Quarry results; showing soda4LCA results.</p>}
      {error && <p className="text-xs text-red-600">{error}</p>}
      {items && items.length === 0 && <p className="text-xs text-gray-500">No EPDs with GWP data found.</p>}
      <ul className="divide-y rounded border bg-white">
        {items?.map((it) => (
          <li key={`${it.source}-${it.id}`} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
            <div>
              <div className="font-medium">{it.name}</div>
              <div className="text-gray-500">{it.manufacturer} · per {it.declared_unit} · A1–A3 {fmtNum(it.a1a3_gwp)} · stages {it.stages.join(' ')}{it.valid_until ? ` · valid until ${it.valid_until}` : ''}</div>
              <div className="flex gap-1"><SourceBadge source={it.source === 'cache' ? it.epd_source ?? 'cache' : it.source} cached={it.source === 'cache'} />{it.standard && <Badge title="EN 15804 version">{it.standard.replace('EN 15804', '')}</Badge>}{it.quality_flags.map((f) => <Badge key={f} title={FLAG_HELP[f]} tone={RED_FLAGS.has(f) ? 'red' : 'amber'}>{FLAG_LABEL[f] ?? f}</Badge>)}</div>
            </div>
            <Button size="sm" onClick={() => onPick(it)}>Use</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Extracted = { product_name: string; manufacturer: string | null; declared_unit: string; declared_unit_amount: number; density_kg_m3: number | null; valid_until: string | null; document_code: string | null; stages: { stage: string; gwp_total: number; page: number | null }[] };

function PdfUpload({ lineItemId, onConfirm }: { lineItemId: number; onConfirm: (epdId: number) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ epdId: number; extracted: Extracted } | null>(null);
  async function upload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    fd.set('lineItemId', String(lineItemId));
    const res = await fetch('/api/epds/upload-pdf', { method: 'POST', body: fd });
    const body = await res.json();
    setBusy(false);
    if (!res.ok) return setError(body.error);
    setResult(body);
  }
  if (result) {
    const x = result.extracted;
    return (
      <div className="space-y-2 text-xs">
        <p className="font-medium">Check the extracted values before using them:</p>
        <p>{x.product_name} · {x.manufacturer} · {x.document_code} · per {x.declared_unit_amount} {x.declared_unit}{x.density_kg_m3 ? ` · ${x.density_kg_m3} kg/m³` : ''} · valid until {x.valid_until ?? 'unknown'}</p>
        <table className="rounded border bg-white"><tbody>{x.stages.map((s) => <tr key={s.stage}><td className="px-2">{s.stage}</td><td className="px-2 text-right tabular-nums">{s.gwp_total}</td><td className="px-2 text-gray-500">p. {s.page ?? '?'}</td></tr>)}</tbody></table>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => onConfirm(result.epdId)}>Values are correct, use this EPD</Button>
          <Button size="sm" variant="ghost" onClick={() => setResult(null)}>Discard</Button>
        </div>
      </div>
    );
  }
  return (
    <form onSubmit={upload} className="flex items-center gap-2 text-xs">
      <Input type="file" name="file" accept="application/pdf" required className="max-w-sm" />
      <Button type="submit" size="sm" disabled={busy}>{busy ? 'Reading PDF…' : 'Extract EPD'}</Button>
      {error && <span className="text-red-600">{error}</span>}
      <span className="text-gray-500">Have the manufacturer&apos;s EPD as a PDF? The AI reads it; nothing is used until you confirm the values.</span>
    </form>
  );
}
