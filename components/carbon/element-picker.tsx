'use client';

/**
 * Material picker for one 3D element: take the element's build-up from another variant, or pick
 * another EPD for one of its layers. Changes are saved by /api/variants/[id]/elements/[globalId]
 * (lib/mix): an imported variant is copied into "<name> – custom", a custom one gets a new version.
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatusChip } from '@/components/carbon/ui';
import { fmtKg, fmtNum } from '@/lib/format';
import { cn } from '@/lib/utils';
import { EpdSearch, type SearchItem } from '@/app/(dashboard)/projects/[id]/variants/[vid]/materials-table';
import type { ElementOptions, OptionLine } from '@/lib/mix/store';

const kg = (v: number | null) => (v === null ? '–' : `${fmtKg(v, Math.abs(v) < 10 ? 1 : 0)} kg`);

function epdBody(it: SearchItem) {
  return it.source === 'quarry'
    ? { source: 'quarry', quarryProductId: Number(it.id) }
    : it.source === 'soda4lca'
      ? { source: 'soda4lca', externalId: String(it.id) }
      : { source: 'epd', epdId: it.epdId };
}

export function ElementPicker({ variantId, globalId, onClose }: { variantId: number; globalId: string; onClose: () => void }) {
  const router = useRouter();
  const [opts, setOpts] = useState<ElementOptions | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [searchFor, setSearchFor] = useState<number | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    setOpts(null);
    setLoadError(null);
    setSearchFor(null);
    setDone(null);
    setError(null);
    fetch(`/api/variants/${variantId}/elements/${encodeURIComponent(globalId)}`, { signal: ctrl.signal })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? 'Could not load the options');
        setOpts(body);
      })
      .catch((e: Error) => e.name !== 'AbortError' && setLoadError(e.message));
    return () => ctrl.abort();
  }, [variantId, globalId]);

  async function apply(key: string, body: object) {
    setBusy(key);
    setError(null);
    const r = await fetch(`/api/variants/${variantId}/elements/${encodeURIComponent(globalId)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const out = await r.json().catch(() => ({}));
    setBusy(null);
    if (!r.ok) return setError(out.error ?? 'Could not save the change');
    setSearchFor(null);
    if (out.created) {
      // The first change creates the custom variant: open it on the 3D tab.
      router.push(`/projects/${out.projectId}?variant=${out.variantId}&tab=model#variant`);
    } else {
      setDone(`Saved as version ${out.versionNumber}: ${out.note}`);
      router.refresh();
    }
  }

  return (
    <div className="rounded-xl border bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-medium text-gray-900">{opts?.label ?? 'Element'}</div>
          <div className="text-xs text-gray-500">Change the material of this element</div>
        </div>
        <button onClick={onClose} className="text-xs text-gray-500 hover:underline">Close</button>
      </div>
      {!opts && !loadError && <p className="mt-3 inline-flex items-center text-sm text-gray-500"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Loading options…</p>}
      {loadError && <p className="mt-3 text-sm text-red-700">{loadError}</p>}
      {opts && (
        <div className="mt-3 space-y-4">
          <p className="rounded-md bg-gray-50 px-2 py-1.5 text-xs text-gray-600">
            {opts.isCustom
              ? 'Each change is saved as a new version of this custom variant.'
              : 'Your first change creates a custom copy of this variant. The imported variants stay unchanged for comparison.'}
          </p>

          <section>
            <h3 className="text-xs font-medium uppercase tracking-wide text-gray-500">Now · {kg(opts.currentA1a3)} CO₂e (A1–A3)</h3>
            <ul className="mt-1 divide-y text-sm">
              {opts.current.map((l) => (
                <CurrentLine
                  key={l.lineItemId}
                  l={l}
                  open={searchFor === l.lineItemId}
                  busy={busy === `epd-${l.lineItemId}`}
                  disabled={busy !== null}
                  onToggle={() => setSearchFor(searchFor === l.lineItemId ? null : l.lineItemId)}
                  onPick={(it) => apply(`epd-${l.lineItemId}`, { kind: 'epd', lineItemId: l.lineItemId, epd: epdBody(it) })}
                />
              ))}
              {opts.current.length === 0 && <li className="py-2 text-gray-500">No bill-of-quantities lines are linked to this element.</li>}
            </ul>
          </section>

          <section>
            <h3 className="text-xs font-medium uppercase tracking-wide text-gray-500">Whole build-up from another variant</h3>
            {opts.alternatives.length === 0 && <p className="mt-1 text-sm text-gray-500">{opts.tag ? `No other variant has ${opts.tag}.` : 'This element has no tag, so it cannot be found in other variants.'}</p>}
            <ul className="mt-1 space-y-2">
              {opts.alternatives.map((a) => {
                const delta = a.a1a3 !== null && opts.currentA1a3 !== null ? a.a1a3 - opts.currentA1a3 : null;
                return (
                  <li key={a.variantId} className="rounded-lg border p-2 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium">As in {a.name}</div>
                        <div className="truncate text-xs text-gray-500" title={a.lines.map((l) => l.material).join(', ')}>{a.lines.map((l) => l.material).join(' · ')}</div>
                      </div>
                      <div className="shrink-0 text-right text-xs tabular-nums">
                        <div>{kg(a.a1a3)}</div>
                        {delta !== null && <div className={cn(delta < 0 ? 'text-emerald-700' : delta > 0 ? 'text-red-700' : 'text-gray-500')}>{delta > 0 ? '+' : ''}{fmtKg(delta, 0)} kg</div>}
                      </div>
                    </div>
                    {a.counted < a.lines.length && <p className="mt-1 text-[11px] text-amber-700">{a.lines.length - a.counted} of {a.lines.length} lines not counted in {a.name} yet; the comparison is incomplete.</p>}
                    <Button size="sm" variant="outline" className="mt-2" disabled={busy !== null} onClick={() => apply(`bu-${a.variantId}`, { kind: 'buildup', fromVariantId: a.variantId })}>
                      {busy === `bu-${a.variantId}` ? <><Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />Saving…</> : 'Use this build-up'}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </section>

          {error && <p className="text-sm text-red-700">{error}</p>}
          {done && <p className="text-sm text-emerald-700">{done}</p>}
        </div>
      )}
    </div>
  );
}

function CurrentLine({ l, open, busy, disabled, onToggle, onPick }: { l: OptionLine; open: boolean; busy: boolean; disabled: boolean; onToggle: () => void; onPick: (it: SearchItem) => void }) {
  return (
    <li className="space-y-1 py-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-medium">{l.material}</div>
          <div className="truncate text-xs text-gray-500">{fmtNum(l.quantity, 3)} {l.unit}{l.epd ? ` ← ${l.epd}` : ' · no EPD'}</div>
        </div>
        <div className="shrink-0 text-right text-xs">
          <div className="tabular-nums">{kg(l.a1a3)}</div>
          {l.status && <StatusChip status={l.status} />}
        </div>
      </div>
      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={disabled} onClick={onToggle}>
        {busy ? <><Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />Saving…</> : open ? 'Cancel' : 'Change material'}
      </Button>
      {open && !busy && <EpdSearch initial={l.material} onPick={onPick} />}
    </li>
  );
}
