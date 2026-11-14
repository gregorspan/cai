import Link from 'next/link';
import { cookies } from 'next/headers';
import type { EngineLine, StageGroupKey } from '@/lib/calc/engine';
import { pairSentence, rangeOffsets, runMonteCarlo, type QuantitySources } from '@/lib/calc/montecarlo';
import { UNCERTAINTY_COOKIE, uncertaintyFromCookie } from '@/lib/calc/uncertainty';
import { fmtT } from '@/lib/format';
import { ComparisonChart, type ComparisonDatum } from '@/components/carbon/charts';
import { rangeKey } from '@/components/carbon/range-key';
import { Details, Td, Th } from '@/components/carbon/ui';

type Variant = { id: number; name: string; lines: EngineLine[]; quantitySources: QuantitySources | null };
type Group = { key: StageGroupKey; label: string };

/**
 * Comparison chart with Monte Carlo P5–P95 error bars, plus median/range per variant and the
 * pairwise "X is lower than Y in N % of runs" lines (#8). Rendered inside <Suspense>, so the
 * rest of the project page is shown while the runs are calculated.
 */
export async function UncertaintyComparison({ variants, groups, allStages }: { variants: Variant[]; groups: readonly Group[]; allStages: boolean }) {
  const settings = uncertaintyFromCookie((await cookies()).get(UNCERTAINTY_COOKIE)?.value);
  // Let the page shell stream before the CPU-bound runs start.
  await new Promise((r) => setImmediate(r));
  const mc = runMonteCarlo(variants.map((v) => ({ key: String(v.id), lines: v.lines, quantitySources: v.quantitySources ?? undefined })), { settings });
  const byKey = new Map(mc.variants.map((r) => [r.key, r]));
  const names = Object.fromEntries(variants.map((v) => [String(v.id), v.name]));

  const chartData: ComparisonDatum[] = groups.map((g) => {
    const row: ComparisonDatum = { group: g.label };
    for (const v of variants) {
      const s = byKey.get(String(v.id))!.byStageGroup[g.key];
      row[v.name] = s.deterministic;
      row[rangeKey(v.name)] = rangeOffsets(s, s.deterministic);
    }
    return row;
  });
  const pairs = mc.pairs.map((p) => ({ a1a3: pairSentence(p, 'a1a3', names, mc.runs), aToC: pairSentence(p, 'aToC', names, mc.runs) }));

  return (
    <>
      <ComparisonChart data={chartData} variants={variants.map((v) => v.name)} withRanges />
      <p className="text-xs text-gray-500">Shorter bars mean less carbon. The small error bars show the likely range (P5–P95).</p>
      <Details summary="How certain is this? (Monte Carlo ranges)" className="mt-3 border-gray-200 shadow-none">
      <div className="overflow-x-auto rounded-lg border">
        <table className="min-w-full divide-y text-sm">
          <thead className="bg-gray-50">
            <tr>
              <Th>Variant</Th>
              <Th className="text-right">A1–A3 median (t)</Th>
              <Th className="text-right">A1–A3 P5–P95 (t)</Th>
              {allStages && <Th className="text-right">A–C median (t)</Th>}
              {allStages && <Th className="text-right">A–C P5–P95 (t)</Th>}
            </tr>
          </thead>
          <tbody className="divide-y">
            {variants.map((v) => {
              const r = byKey.get(String(v.id))!;
              return (
                <tr key={v.id}>
                  <Td>{v.name}</Td>
                  <Td className="text-right tabular-nums">{fmtT(r.a1a3.median)}</Td>
                  <Td className="text-right tabular-nums">{fmtT(r.a1a3.p5)} – {fmtT(r.a1a3.p95)}</Td>
                  {allStages && <Td className="text-right tabular-nums">{fmtT(r.aToC.median)}</Td>}
                  {allStages && <Td className="text-right tabular-nums">{fmtT(r.aToC.p5)} – {fmtT(r.aToC.p95)}</Td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {pairs.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm text-gray-800">
          {pairs.map((p) => (
            <li key={`${p.a1a3.winner}-${p.a1a3.loser}`}>
              {p.a1a3.text} (A1–A3)
              {allStages && <span className="text-gray-600">; on A–C {Math.round(p.aToC.share * 100)}% for {names[p.aToC.winner]}</span>}.
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-gray-500">
        Error bars and ranges: P5–P95 of {mc.runs.toLocaleString('en-US')} Monte Carlo runs (seed {mc.seed}). Each run varies quantities (±{pct(settings.quantity.ifc)} from IFC, ±{pct(settings.quantity.excel)} from Excel), EPD values (±{pct(settings.epd.product_specific)} product-specific, ±{pct(settings.epd.industry_average)} industry average, ±{pct(settings.epd.generic)} generic) and density/thickness (±{pct(settings.conversion)}) with triangular distributions; an EPD used by two variants gets the same draw in both. Bars show the calculated value. <Link href="/dashboard/uncertainty" className="text-blue-700 underline">Change the ranges</Link>.
      </p>
      </Details>
    </>
  );
}

const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
