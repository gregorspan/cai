'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Banner, StatusChip } from '@/components/carbon/ui';

type Pending = { id: number; name: string; status: string; statusMessage: string | null };
type Progress = { totalLines: number; matchedLines: number; remainingMaterials: number; done: boolean; quarryOffline: boolean; usedSoda4lca?: boolean; errors: { material: string; error: string }[]; status: string };

/** Loops POST /api/variants/:id/match-batch (5 materials per request) until every variant is matched. */
export function MatchRunner({ variants }: { variants: Pending[] }) {
  const router = useRouter();
  const [progress, setProgress] = useState<Record<number, Progress>>({});
  const [error, setError] = useState<Record<number, string>>({});
  const [running, setRunning] = useState(false);
  const [offline, setOffline] = useState(false);
  const [soda, setSoda] = useState(false);
  const started = useRef(false);

  async function run() {
    setRunning(true);
    for (const v of variants) {
      setError((e) => ({ ...e, [v.id]: '' }));
      for (let i = 0; i < 200; i++) {
        const res = await fetch(`/api/variants/${v.id}/match-batch`, { method: 'POST' });
        const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        if (!res.ok) {
          setError((e) => ({ ...e, [v.id]: body.error ?? 'Matching failed' }));
          break;
        }
        setProgress((p) => ({ ...p, [v.id]: body }));
        if (body.quarryOffline) setOffline(true);
        if (body.usedSoda4lca) setSoda(true);
        if (body.done) break;
        if (body.status === 'error') {
          setError((e) => ({ ...e, [v.id]: body.errors.map((x: { material: string; error: string }) => `${x.material}: ${x.error}`).join('; ') }));
          break;
        }
      }
    }
    setRunning(false);
    router.refresh();
  }

  useEffect(() => {
    if (started.current) return;
    if (variants.some((v) => v.status === 'uploaded' || v.status === 'matching')) {
      started.current = true;
      void run();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="space-y-3 rounded-xl border bg-white p-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-medium text-gray-900">EPD matching</h2>
          <p className="text-xs text-gray-500">Finding verified carbon data (an EPD) for each material. You can leave this page; press &ldquo;Resume matching&rdquo; when you come back.</p>
        </div>
        <Button size="sm" variant="outline" onClick={run} disabled={running}>{running ? 'Matching…' : 'Resume matching'}</Button>
      </div>
      {offline && <Banner>{soda ? 'Quarry offline, using soda4LCA and cached data.' : 'Quarry offline, using cached data.'}</Banner>}
      {!offline && soda && <p className="text-xs text-gray-500">Some materials had no Quarry result and were matched against soda4LCA.</p>}
      {variants.map((v) => {
        const p = progress[v.id];
        const pct = p && p.totalLines ? Math.round((p.matchedLines / p.totalLines) * 100) : 0;
        return (
          <div key={v.id} className="space-y-1">
            <div className="flex items-center justify-between text-sm">
              <span>{v.name} <StatusChip status={p?.done ? 'ready' : v.status} /></span>
              <span className="tabular-nums text-gray-500">{p ? `${p.matchedLines}/${p.totalLines} lines · ${p.remainingMaterials} materials left` : ''}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-[#2a78d6] transition-all" style={{ width: `${pct}%` }} />
            </div>
            {(error[v.id] || (v.status === 'error' && !p && v.statusMessage)) && (
              <p className="whitespace-pre-wrap text-xs text-red-600">{error[v.id] || v.statusMessage}</p>
            )}
          </div>
        );
      })}
    </section>
  );
}
