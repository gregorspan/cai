'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Td, Th } from '@/components/carbon/ui';
import { fmtKg } from '@/lib/format';

type Swap = {
  groupKey: string;
  materialText: string;
  lineItemIds: number[];
  currentKg: number;
  alternativeKg: number;
  savedKg: number;
  pctOfTotal: number;
  current: { productName: string; manufacturer?: string | null; country?: string | null } | null;
  alternative: { productName: string; quarryProductId: number | null; reason: string; manufacturer?: string | null; country?: string | null; validUntil?: string | null; daysValid?: number | null };
  transportCounted?: boolean;
  costDeltaEur: number | null;
  missingPrices: string[];
};
type Excluded = { country: number; country_unknown: number; expired: number; validity_unknown: number };
type Result = { totalKg: number; swaps: Swap[]; otherOptions: Swap[]; savedKg: number; achievedPct: number; targetReached: boolean; errors: string[]; excluded?: Excluded };

/** "valid 3 yr 2 mo" style, from whole days. */
function validFor(days: number | null | undefined): string | null {
  if (days === null || days === undefined) return null;
  if (days < 0) return 'expired';
  if (days < 62) return `valid ${days} days`;
  const months = Math.floor(days / 30.44);
  const y = Math.floor(months / 12);
  const m = months % 12;
  return `valid ${y ? `${y} yr ` : ''}${m ? `${m} mo` : ''}`.trim();
}

function Origin({ manufacturer, country }: { manufacturer?: string | null; country?: string | null }) {
  if (!manufacturer && !country) return null;
  return (
    <div className="text-gray-500">
      {manufacturer}
      {country && <span className={`ml-1 rounded px-1 text-[10px] font-medium ${country === 'SI' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-700'}`}>{country}</span>}
    </div>
  );
}

export function OptimizePanel({ variantId, projectId, ready }: { variantId: number; projectId: number; ready: boolean }) {
  const router = useRouter();
  const [target, setTarget] = useState(20);
  const [slovenianOnly, setSlovenianOnly] = useState(true);
  const [includeNeighbours, setIncludeNeighbours] = useState(false);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  async function run() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/variants/${variantId}/optimize`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ target_reduction_pct: target, slovenian_only: slovenianOnly, include_neighbours: includeNeighbours }) });
    const body = await res.json();
    setBusy(false);
    if (!res.ok) return setError(body.error);
    setResult(body);
    setSelected(new Set(body.swaps.map((s: Swap) => s.groupKey)));
  }

  async function create() {
    if (!result) return;
    setCreating(true);
    const swaps = [...result.swaps, ...result.otherOptions]
      .filter((s) => selected.has(s.groupKey) && s.alternative.quarryProductId)
      .map((s) => ({ lineItemIds: s.lineItemIds, quarryProductId: s.alternative.quarryProductId! }));
    const res = await fetch(`/api/variants/${variantId}/apply-swaps`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ swaps }) });
    const body = await res.json();
    setCreating(false);
    if (!res.ok) return setError(body.error);
    router.push(`/projects/${projectId}/variants/${body.variantId}`);
  }

  const all = result ? [...result.swaps, ...result.otherOptions] : [];
  const chosenKg = all.filter((s) => selected.has(s.groupKey)).reduce((a, s) => a + s.savedKg, 0);

  return (
    <section className="space-y-4">
      <p className="text-sm text-gray-600">
        Choose how much you want to cut the product-stage carbon (A1–A3; transport A4 is added when both EPDs declare it). The app looks for materials that do the same job with less carbon
        (e.g. a lower-carbon concrete of the same strength) for the biggest sources. Your variant is not changed: ticked swaps are saved as a new variant you can compare.
      </p>
      <div className="flex flex-wrap items-center gap-4 rounded-xl border bg-white p-4">
        <label htmlFor="target" className="text-sm font-medium">Cut A1–A3 by</label>
        <input id="target" type="range" min={5} max={50} step={5} value={target} onChange={(e) => setTarget(Number(e.target.value))} className="w-60 accent-[#2a78d6]" />
        <span className="w-12 tabular-nums text-sm">{target}%</span>
        <Button onClick={run} disabled={busy || !ready}>{busy ? 'Searching Quarry…' : 'Find swaps'}</Button>
        {!ready && <span className="text-xs text-gray-500">Finish matching first.</span>}
        <div className="flex w-full flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={slovenianOnly} onChange={(e) => setSlovenianOnly(e.target.checked)} />Slovenian suppliers only</label>
          <label className={`flex items-center gap-1.5 ${slovenianOnly ? '' : 'text-gray-400'}`} title="Austria, Italy, Hungary and Croatia"><input type="checkbox" disabled={!slovenianOnly} checked={includeNeighbours} onChange={(e) => setIncludeNeighbours(e.target.checked)} />Include neighbouring countries (AT, IT, HU, HR)</label>
          <span className="text-gray-500" title="Alternatives whose EPD has expired, or states no validity date, are never proposed.">Valid EPDs only (always on)</span>
        </div>
        {error && <span className="text-sm text-red-600">{error}</span>}
      </div>
      {busy && <p className="text-sm text-gray-500">Searching alternatives for the top hotspot materials. This can take a minute.</p>}
      {result && (
        <div className="space-y-3">
          <p className="text-sm">
            {result.targetReached ? 'Target reached' : 'Target not reached with the alternatives found'}: proposed swaps save <b>{fmtKg(result.savedKg)} kg CO₂e</b> ({result.achievedPct.toFixed(1)}% of {fmtKg(result.totalKg)} kg).
          </p>
          <div className="overflow-x-auto rounded-xl border bg-white">
            <table className="min-w-full divide-y">
              <thead className="bg-gray-50"><tr><Th></Th><Th>Material</Th><Th>Current EPD</Th><Th>Proposed EPD</Th><Th className="text-right">kg saved</Th><Th className="text-right">% of total</Th><Th className="text-right">Cost change</Th></tr></thead>
              <tbody className="divide-y">
                {all.length === 0 && <tr><Td colSpan={7} className="text-center text-gray-500">No functionally equivalent lower-carbon alternatives found.</Td></tr>}
                {all.map((s) => (
                  <tr key={s.groupKey} className={result.swaps.includes(s) ? '' : 'text-gray-500'}>
                    <Td><input type="checkbox" aria-label={`Apply swap for ${s.materialText}`} checked={selected.has(s.groupKey)} onChange={(e) => setSelected((cur) => { const n = new Set(cur); if (e.target.checked) n.add(s.groupKey); else n.delete(s.groupKey); return n; })} /></Td>
                    <Td><div className="font-medium">{s.materialText}</div><div className="text-xs text-gray-500">{s.lineItemIds.length} lines</div></Td>
                    <Td className="text-xs">{s.current?.productName}<Origin manufacturer={s.current?.manufacturer} country={s.current?.country} /><div className="tabular-nums text-gray-500">{fmtKg(s.currentKg)} kg</div></Td>
                    <Td className="text-xs">
                      {s.alternative.productName}
                      <Origin manufacturer={s.alternative.manufacturer} country={s.alternative.country} />
                      <div className="text-gray-500" title={s.alternative.validUntil ? `EPD valid until ${s.alternative.validUntil}` : undefined}>{validFor(s.alternative.daysValid)}</div>
                      <div className="tabular-nums text-gray-500">{fmtKg(s.alternativeKg)} kg{s.transportCounted ? <span title="Both EPDs declare transport to site (A4), so it is included on both sides."> · incl. A4 transport</span> : null}</div>
                      <div className="italic text-gray-500">{s.alternative.reason}</div>
                    </Td>
                    <Td className="text-right tabular-nums">{fmtKg(s.savedKg)}</Td>
                    <Td className="text-right tabular-nums">{s.pctOfTotal.toFixed(1)}%</Td>
                    <Td className="text-right text-xs">{s.costDeltaEur !== null ? `${s.costDeltaEur >= 0 ? '+' : ''}${fmtKg(s.costDeltaEur)} €` : <a href="/settings/prices" className="text-blue-700 underline" title={s.missingPrices.join(', ')}>add price</a>}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.excluded && Object.values(result.excluded).some((n) => n > 0) && (
            <p className="text-xs text-gray-500">
              Not proposed: {[
                result.excluded.country && `${result.excluded.country} from other countries`,
                result.excluded.country_unknown && `${result.excluded.country_unknown} with unknown manufacturer country`,
                result.excluded.expired && `${result.excluded.expired} with an expired EPD`,
                result.excluded.validity_unknown && `${result.excluded.validity_unknown} with no EPD validity date`,
              ].filter(Boolean).join(', ')}.
            </p>
          )}
          {result.errors.length > 0 && <p className="text-xs text-amber-700">Some materials could not be searched: {result.errors.join('; ')}</p>}
          <div className="flex items-center gap-3">
            <Button onClick={create} disabled={creating || selected.size === 0}>{creating ? 'Creating…' : 'Create optimized variant'}</Button>
            <span className="text-sm text-gray-600">Selected swaps save {fmtKg(chosenKg)} kg CO₂e.</span>
          </div>
        </div>
      )}
    </section>
  );
}
