import Link from 'next/link';
import { Suspense } from 'react';
import { STAGE_GROUPS } from '@/lib/calc/engine';
import { fmtKg, fmtT } from '@/lib/format';
import { pageTeam, projectView } from '@/lib/views';
import { ComparisonChart } from '@/components/carbon/charts';
import { Badge, Details, StatusChip, Td, Th } from '@/components/carbon/ui';
import { BadgeCheck, ChevronRight, Leaf, LineChart, Plus } from 'lucide-react';
import { Intro, Term } from '@/components/carbon/term';
import { AddVariantForm } from './add-variant-form';
import { MatchRunner } from './match-runner';
import { ProjectSettings } from './project-settings';
import { RecommendationCard } from './recommendation';
import { UncertaintyComparison } from './uncertainty';
import { recommend } from '@/lib/recommend';
import { compareCompleteness } from '@/lib/completeness/compare';
import { BiogenicToggle } from '@/components/carbon/biogenic-toggle';
import { getIncludeBiogenic } from '@/lib/prefs';
import { cn } from '@/lib/utils';
import { VariantWorkspace } from './variants/[vid]/variant-workspace';

export const dynamic = 'force-dynamic';

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ variant?: string; tab?: string; v?: string }>;
}) {
  const sp = await searchParams;
  const { teamId, ent } = await pageTeam();
  const includeBiogenic = await getIncludeBiogenic();
  const { project, variants } = await projectView(teamId, Number((await params).id), ent.allStages, includeBiogenic);
  const ready = variants.filter((v) => v.result);
  const groups = ent.allStages ? STAGE_GROUPS : STAGE_GROUPS.filter((g) => g.key === 'product');
  const chartData = groups.map((g) => ({
    group: g.label,
    ...Object.fromEntries(ready.map((v) => [v.name, v.result!.byStageGroup[g.key]])),
  }));
  const rec = recommend(
    ready.map((v) => ({
      id: v.id,
      name: v.name,
      a1a3Kg: v.result!.totals['A1-A3'],
      acKg: ent.allStages ? v.result!.totals['A-C_declared'] : null,
      perM2: v.result!.totals.perM2A1A3,
      coveragePct: v.result!.coverage.pctIncluded,
      linesExcluded: v.result!.excluded.length,
      needsReview: v.result!.lines.filter((l) => l.effectiveStatus === 'needs_review').length,
      lines: v.result!.lines.filter((l) => l.included && l.a1a3 !== null).map((l) => ({ materialText: l.materialText, kg: l.a1a3! })),
    }))
  );
  // Missing data across variants (#23): boundaries, data quality, and whether gaps could change the ranking.
  const completenessWarnings = compareCompleteness(ready.filter((v) => v.completeness).map((v) => ({ id: v.id, name: v.name, summary: v.completeness! })));
  const pending = variants.filter((v) => v.status !== 'ready').map((v) => ({ id: v.id, name: v.name, status: v.status, statusMessage: v.statusMessage }));

  // The selected variant opens inline below the comparison (?variant=<id>); default: the recommended one.
  const selected = variants.find((v) => v.id === Number(sp.variant)) ?? variants.find((v) => v.id === rec.best?.id) ?? variants[0];
  const selectHref = (id: number, tab?: string) => `/projects/${project.id}?variant=${id}${tab ? `&tab=${tab}` : ''}#variant`;

  const highGaps = (v: (typeof variants)[number]) => v.completeness?.byPriority.high ?? 0;

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 space-y-6">
      <div>
        <Link href="/projects" className="text-sm text-gray-500 hover:underline">← Projects</Link>
        <div className="mt-1 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">{project.name}</h1>
            <p className="text-sm text-gray-500">{project.buildingType ?? 'Building'}{project.gfaM2 ? '' : ' · set the floor area to see values per m²'}</p>
          </div>
          <ProjectSettings projectId={project.id} gfa={project.gfaM2} />
        </div>
      </div>

      {variants.length === 0 && (
        <>
          <Intro>
            Add your first <Term k="variant">variant</Term>: drop the <Term k="boq">bill of quantities</Term> and, optionally, the <Term k="ifc">IFC model</Term>, or press &ldquo;Try with sample files&rdquo;.
          </Intro>
          <AddVariantForm projectId={project.id} remaining={ent.maxVariants} />
        </>
      )}

      {pending.length > 0 && <MatchRunner variants={pending} />}

      <RecommendationCard rec={rec} projectId={project.id} optimizer={ent.optimizer} hasGfa={!!project.gfaM2} warnings={completenessWarnings.map((w) => w.text)} />

      {variants.length > 0 && (
        <section>
          <h2 className="text-lg font-medium text-gray-900">Variants</h2>
          <div className="mt-3 overflow-x-auto rounded-xl border bg-white">
            <table className="min-w-full divide-y">
              <thead className="bg-gray-50">
                <tr>
                  <Th>Variant</Th>
                  <Th className="text-right"><Term k="a1a3" align="right" /> t <Term k="co2e" align="right" /></Th>
                  {ent.allStages && <Th className="text-right"><Term k="ac" align="right" /> t</Th>}
                  {project.gfaM2 ? <Th className="text-right">kg / m²</Th> : null}
                  <Th className="text-right"><Term k="coverage" align="right" /></Th>
                  <Th className="text-right">Data gaps</Th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {variants.map((v) => (
                  <tr key={v.id} className={cn('hover:bg-gray-50', v.id === selected?.id && 'bg-emerald-50/60')}>
                    <Td>
                      <Link href={selectHref(v.id)} className="font-medium text-gray-900 hover:underline">{v.name}</Link>
                      {v.status !== 'ready' && <span className="ml-2"><StatusChip status={v.status} /></span>}
                    </Td>
                    <Td className="text-right tabular-nums">{fmtT(v.result?.totals['A1-A3'])}</Td>
                    {ent.allStages && <Td className="text-right tabular-nums">{fmtT(v.result?.totals['A-C_declared'])}</Td>}
                    {project.gfaM2 ? <Td className="text-right tabular-nums">{fmtKg(v.result?.totals.perM2A1A3, 0)}</Td> : null}
                    <Td className="text-right tabular-nums">{v.result ? `${v.result.coverage.pctIncluded.toFixed(0)}%` : '–'}</Td>
                    <Td className="text-right">
                      {v.completeness ? (
                        <Link href={selectHref(v.id, 'completeness')} className="hover:underline">
                          {highGaps(v) > 0 ? <Badge tone="red">{highGaps(v)} important</Badge> : <Badge tone="green">none important</Badge>}
                        </Link>
                      ) : '–'}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-gray-500">Tonnes of CO₂ equivalent, lower is better. Coverage = share of material lines that are counted. Click a variant to open its details below.</p>
        </section>
      )}

      {ready.length >= 1 && (
        <section className="rounded-xl border bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-medium text-gray-900">By <Term k="stages">life-cycle stage</Term></h2>
            <BiogenicToggle on={includeBiogenic} />
          </div>
          {!ent.allStages && <p className="mt-1 text-xs text-gray-500">Free plan: only A1–A3 is shown. Studio shows A4–C4 and D.</p>}
          <Suspense fallback={<ComparisonChart data={chartData} variants={ready.map((v) => v.name)} />}>
            <UncertaintyComparison variants={ready.map((v) => ({ id: v.id, name: v.name, lines: v.lines!, quantitySources: v.quantitySources }))} groups={groups} allStages={ent.allStages} />
          </Suspense>
          {ready.length > 4 && <p className="text-xs text-gray-500">The chart shows the first 4 variants; the table lists all.</p>}
        </section>
      )}

      {selected && (
        <section id="variant" className="scroll-mt-4 border-t pt-6">
          <VariantWorkspace
            key={selected.id}
            projectId={project.id}
            variantId={selected.id}
            tab={selected.id === Number(sp.variant) ? sp.tab : undefined}
            versionNumber={selected.id === Number(sp.variant) && sp.v ? Number(sp.v) : null}
            base={`/projects/${project.id}?variant=${selected.id}&`}
            embedded
            title={
              variants.length > 1 ? (
                <div role="tablist" aria-label="Variant" className="inline-flex flex-wrap rounded-lg border bg-gray-50 p-0.5 text-sm">
                  {variants.map((v) => (
                    <Link
                      key={v.id}
                      role="tab"
                      aria-selected={v.id === selected.id}
                      href={selectHref(v.id, sp.tab)}
                      scroll={false}
                      className={cn('rounded-md px-3 py-1.5', v.id === selected.id ? 'bg-white font-medium text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-900')}
                    >
                      {v.name}
                    </Link>
                  ))}
                </div>
              ) : undefined
            }
          />
        </section>
      )}

      {variants.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {ready.length >= 2 && (
            <NextStep
              href={`/projects/${project.id}/whole-life`}
              icon={<LineChart className="h-5 w-5" />}
              title="Whole-life carbon over time"
              text="Add energy use and replacements to see which variant is lower after 30 or 50 years."
            />
          )}
          <NextStep
            href={`/projects/${project.id}/certification`}
            icon={<BadgeCheck className="h-5 w-5" />}
            title="Certification readiness"
            text="LEED v5 and BREEAM: which credits your data already supports and what is still open."
          />
          {ready.length >= 1 && (
            <NextStep
              href={`/projects/${project.id}/sustainability`}
              icon={<Leaf className="h-5 w-5" />}
              title="Sustainability beyond carbon"
              text="EU Taxonomy, Level(s), New European Bauhaus, energy, comfort, circularity and the 2050 roadmap."
            />
          )}
        </div>
      )}

      {variants.length > 0 && (
        <Details summary={<span className="flex items-center gap-2"><Plus className="h-4 w-4" /> Add a variant</span>}>
          <AddVariantForm projectId={project.id} remaining={ent.maxVariants - variants.length} bare />
        </Details>
      )}
    </main>
  );
}

function NextStep({ href, icon, title, text }: { href: string; icon: React.ReactNode; title: string; text: string }) {
  return (
    <Link href={href} className="group flex items-start gap-3 rounded-xl border bg-white p-4 hover:border-gray-400">
      <span className="mt-0.5 text-[#1baf7a]">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium text-gray-900">{title}</span>
        <span className="block text-sm text-gray-600">{text}</span>
      </span>
      <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-gray-400 group-hover:text-gray-700" aria-hidden />
    </Link>
  );
}
