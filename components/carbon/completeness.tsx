import Link from 'next/link';
import { fmtT } from '@/lib/format';
import type { CompletenessSummary } from '@/lib/completeness/detect';
import { Badge, StatTile } from './ui';

const pct = (n: number) => `${n.toFixed(0)} %`;

/** Assessment completeness (#23): element coverage and GWP coverage side by side, never mixed. */
export function CompletenessSummaryPanel({ s, href }: { s: CompletenessSummary; href?: string }) {
  const cov = s.gwp.coveragePct;
  return (
    <section className="rounded-xl border bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium text-gray-900">
          Assessment completeness{' '}
          {s.complete ? <Badge tone="green">complete</Badge> : <Badge tone="amber">partial</Badge>}
        </h2>
        <div className="flex items-center gap-2 text-xs">
          <Badge tone="red">{s.byPriority.high} important</Badge>
          <Badge tone="amber">{s.byPriority.medium} medium</Badge>
          <Badge tone="gray">{s.byPriority.low} minor</Badge>
          {href && <Link href={href} className="ml-2 text-blue-700 hover:underline">See missing data →</Link>}
        </div>
      </div>
      {!s.complete && s.incompleteReasons.length > 0 && (
        <p className="mt-1 text-xs text-amber-800">Not a complete building total: {s.incompleteReasons.join('; ')}.</p>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Element coverage"
          value={`${s.elements.assessed}/${s.elements.total}`}
          unit={pct(s.elements.pct)}
          hint={s.elements.source === 'ifc' ? 'IFC elements whose every material line is counted' : 'Material lines counted (no IFC model)'}
        />
        <StatTile
          label="GWP coverage (A1–A3)"
          value={cov ? (s.gwp.unknownItems ? `≤ ${pct(cov.high)}` : `${pct(cov.low)}–${pct(cov.high)}`) : '–'}
          hint={
            s.gwp.unknownItems
              ? `Share of plausible GWP that is counted; ${s.gwp.unknownItems} uncounted part${s.gwp.unknownItems === 1 ? '' : 's'} cannot be estimated, so this is an upper bound`
              : 'Share of the plausible GWP that is counted'
          }
        />
        <StatTile
          label="Counted GWP (A1–A3)"
          value={fmtT(s.gwp.countedKg)}
          unit="t CO₂e"
          hint={<>verified {fmtT(s.gwp.verifiedKg)} t · with assumptions {fmtT(s.gwp.assumedKg)} t</>}
        />
        <StatTile
          label="Not counted yet"
          value={s.gwp.estimatedMissing.items ? `${fmtT(s.gwp.estimatedMissing.lowKg)}–${fmtT(s.gwp.estimatedMissing.highKg)}` : '0'}
          unit={s.gwp.estimatedMissing.items ? 't CO₂e' : undefined}
          hint={<>estimated for {s.gwp.estimatedMissing.items} part{s.gwp.estimatedMissing.items === 1 ? '' : 's'} from reference ranges; <b>{s.gwp.unknownItems} cannot be estimated</b></>}
        />
      </div>
      <details className="mt-2 text-xs text-gray-500">
        <summary className="cursor-pointer">How this is measured</summary>
        <p className="mt-1">
        {s.lines.included}/{s.lines.total} material lines counted · {s.unmatchedMaterials} unmatched material{s.unmatchedMaterials === 1 ? '' : 's'} · {s.missingQuantities} missing quantit{s.missingQuantities === 1 ? 'y' : 'ies'}
        {s.stagesMissing.length > 0 && <> · stages not declared everywhere: {s.stagesMissing.join(', ')}</>}. {s.longTerm.note}
        {' '}Verified = a person confirmed the EPD, it is product-specific and valid, and the density came from the bill of quantities. Estimates use screening ranges and are never added to the total.
        </p>
      </details>
    </section>
  );
}
