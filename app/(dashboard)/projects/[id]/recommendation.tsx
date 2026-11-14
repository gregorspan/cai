import Link from 'next/link';
import { Award, Lightbulb, TriangleAlert } from 'lucide-react';
import { fmtKg, fmtT } from '@/lib/format';
import type { Recommendation } from '@/lib/recommend';
import { cn } from '@/lib/utils';
import { GreenerButton } from './greener-button';

export function RecommendationCard({ rec, projectId, optimizer, hasGfa, warnings = [] }: { rec: Recommendation; projectId: number; optimizer: boolean; hasGfa: boolean; warnings?: string[] }) {
  if (!rec.best) return null;
  const maxAbs = Math.max(1, ...rec.ranking.map((r) => Math.abs(r.valueKg)));
  const bestHref = `/projects/${projectId}/variants/${rec.best.id}`;
  // Ranking caveats and cross-variant data warnings, shown together and collapsed.
  const notes = [...rec.caveats, ...warnings];

  return (
    <section className="space-y-4 rounded-xl border border-green-200 bg-white p-5">
      <div className="flex items-start gap-3">
        <Award className="mt-0.5 h-5 w-5 shrink-0 text-[#1baf7a]" aria-hidden />
        <div>
          <h2 className="text-lg font-medium text-gray-900">Recommendation</h2>
          <p className="mt-0.5 text-gray-800">{rec.headline}</p>
        </div>
      </div>

      {rec.ranking.length > 1 && (
        <ol className="space-y-2" aria-label="Variants ranked from lowest to highest embodied carbon">
          <li className="text-xs text-gray-500">{rec.basis === 'A-C' ? 'Whole life (A–C, module D excluded)' : 'Product stage (A1–A3)'} · t CO₂e</li>
          {rec.ranking.map((r, i) => (
            <li key={r.id} className="grid grid-cols-[minmax(0,160px)_1fr_auto] items-center gap-3 text-sm">
              <Link href={`/projects/${projectId}/variants/${r.id}`} className={cn('truncate hover:underline', i === 0 ? 'font-medium text-gray-900' : 'text-gray-700')}>
                {i + 1}. {r.name}
              </Link>
              <div className="h-3 overflow-hidden rounded-full bg-gray-100">
                <div
                  className="h-full rounded-full"
                  title={r.valueKg < 0 ? 'Negative: more CO₂ stored than emitted in this stage' : undefined}
                  style={{
                    width: `${Math.max(2, (Math.abs(r.valueKg) / maxAbs) * 100)}%`,
                    background: r.valueKg < 0 ? 'repeating-linear-gradient(45deg,#1baf7a,#1baf7a 4px,#bfe9d6 4px,#bfe9d6 8px)' : i === 0 ? '#1baf7a' : '#9b9a93',
                  }}
                />
              </div>
              <span className="w-44 text-right tabular-nums text-gray-700">
                {fmtT(r.valueKg)} t{hasGfa && r.perM2 !== null && rec.basis === 'A1-A3' ? ` · ${fmtKg(r.perM2)} kg/m²` : ''}
                <span className="ml-1 text-xs text-gray-500">{i === 0 ? 'best' : `+${fmtT(r.diffKg)} t`}</span>
              </span>
            </li>
          ))}
        </ol>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {optimizer ? (
          <GreenerButton variantId={rec.best.id} projectId={projectId} label={`Create a lower-carbon version of ${rec.best.name}`} />
        ) : (
          <Link href="/pricing" className="rounded-full bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700">
            Upgrade to let the app build a lower-carbon version
          </Link>
        )}
        <Link href={`${bestHref}?tab=optimize`} className="text-sm text-blue-700 hover:underline">Pick swaps yourself</Link>
      </div>

      {(notes.length > 0 || rec.ideas.length > 0) && (
        <div className="space-y-2 border-t pt-4">
          {notes.length > 0 && (
            <details className="group text-sm">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-amber-800 [&::-webkit-details-marker]:hidden">
                <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />
                <span>{notes.length} {notes.length === 1 ? 'thing' : 'things'} could change this ranking</span>
                <span className="text-amber-500 transition-transform group-open:rotate-90" aria-hidden>›</span>
              </summary>
              <ul className="mt-2 list-disc space-y-1 rounded-lg bg-amber-50 py-2 pl-8 pr-3 text-amber-900">
                {notes.map((c) => <li key={c}>{c}</li>)}
              </ul>
            </details>
          )}
          {rec.ideas.length > 0 && (
            <details className="group text-sm">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-gray-700 [&::-webkit-details-marker]:hidden">
                <Lightbulb className="h-4 w-4 shrink-0 text-[#eda100]" aria-hidden />
                <span>Ideas to reduce {rec.best.name} further</span>
                <span className="text-gray-400 transition-transform group-open:rotate-90" aria-hidden>›</span>
              </summary>
              <ul className="mt-2 grid gap-2 md:grid-cols-3">
                {rec.ideas.map((idea) => (
                  <li key={idea.material} className="rounded-lg border p-3">
                    <div className="font-medium text-gray-900">{idea.material}</div>
                    <div className="text-xs text-gray-500">{Math.round(idea.share)} % of the total</div>
                    <p className="mt-1 text-gray-700">{idea.suggestion}</p>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-gray-500">
                The automatic version swaps the biggest sources for products that do the same job with less carbon. It is saved as a new variant; the original stays unchanged.
              </p>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
