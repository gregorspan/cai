import Link from 'next/link';
import { Suspense } from 'react';
import { STAGE_GROUPS } from '@/lib/calc/engine';
import { fmtKg, fmtT } from '@/lib/format';
import { pageTeam, projectView } from '@/lib/views';
import { ComparisonChart } from '@/components/carbon/charts';
import { Banner, StatusChip, Td, Th } from '@/components/carbon/ui';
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

export const dynamic = 'force-dynamic';

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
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

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 space-y-8">
      <div>
        <Link href="/projects" className="text-sm text-gray-500 hover:underline">← Projects</Link>
        <div className="mt-1 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">{project.name}</h1>
            <p className="text-sm text-gray-600">{project.buildingType ?? 'Building'} · <Term k="gfa" /> {project.gfaM2 ? `${project.gfaM2} m²` : 'not set (per m² values hidden)'}</p>
          </div>
          <ProjectSettings projectId={project.id} gfa={project.gfaM2} />
        </div>
      </div>

      <Intro>
        {variants.length === 0 ? (
          <>Add your first <Term k="variant">variant</Term> below: drop the <Term k="boq">bill of quantities</Term> and, optionally, the <Term k="ifc">IFC model</Term>, or press &ldquo;Try with sample files&rdquo;.</>
        ) : ready.length < 2 ? (
          <>Open a variant to see its results. Add another variant (e.g. the same building in timber instead of concrete) to compare them here.</>
        ) : (
          <>Lower is better. The table compares every design option of this building; open a variant to see where its carbon comes from and how to reduce it.</>
        )}
      </Intro>

      {variants.length === 0 && <AddVariantForm projectId={project.id} remaining={ent.maxVariants} />}

      {pending.length > 0 && <MatchRunner variants={pending} />}

      <RecommendationCard rec={rec} projectId={project.id} optimizer={ent.optimizer} hasGfa={!!project.gfaM2} />

      {completenessWarnings.length > 0 && (
        <Banner tone={completenessWarnings.some((w) => w.severity === 'high') ? 'amber' : 'blue'}>
          <b>Can the comparison be trusted?</b>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {completenessWarnings.map((w, i) => <li key={i}>{w.text}</li>)}
          </ul>
          <p className="mt-1 text-xs">Open a variant&apos;s Missing data tab to see what is missing and how to resolve it.</p>
        </Banner>
      )}

      <section>
        <h2 className="text-lg font-medium text-gray-900">Variants</h2>
        <div className="mt-3 overflow-x-auto rounded-xl border bg-white">
          <table className="min-w-full divide-y">
            <thead className="bg-gray-50">
              <tr>
                <Th>Variant</Th><Th>Status</Th>
                <Th className="text-right"><Term k="a1a3" /> (t <Term k="co2e" align="right" />)</Th>
                {ent.allStages && <Th className="text-right"><Term k="ac" align="right" /> (t)</Th>}
                <Th className="text-right">kg CO₂e per m² <Term k="gfa" align="right">(A1–A3)</Term></Th>
                <Th className="text-right"><Term k="hotspot" align="right">Hotspots</Term></Th>
                <Th className="text-right"><Term k="coverage" align="right" /></Th>
                <Th className="text-right">Data gaps</Th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {variants.length === 0 && (
                <tr><Td colSpan={8} className="text-center text-gray-500">No variants yet. Upload a bill of quantities and IFC model below.</Td></tr>
              )}
              {variants.map((v) => (
                <tr key={v.id}>
                  <Td>
                    <Link href={`/projects/${project.id}/variants/${v.id}`} className="font-medium text-gray-900 hover:underline">{v.name}</Link>
                    <div className="text-xs text-gray-500">{v.boqFilename}{v.ifcFilename ? ` + ${v.ifcFilename}` : ''}</div>
                  </Td>
                  <Td><StatusChip status={v.status} /></Td>
                  <Td className="text-right tabular-nums">{fmtT(v.result?.totals['A1-A3'])}</Td>
                  {ent.allStages && <Td className="text-right tabular-nums">{fmtT(v.result?.totals['A-C_declared'])}</Td>}
                  <Td className="text-right tabular-nums">{fmtKg(v.result?.totals.perM2A1A3, 1)}</Td>
                  <Td className="text-right tabular-nums">{v.result ? v.result.hotspots.length : '–'}</Td>
                  <Td className="text-right tabular-nums" >
                    {v.result ? `${v.result.coverage.pctIncluded.toFixed(0)}% (${v.result.coverage.linesIncluded}/${v.result.coverage.linesTotal})` : '–'}
                  </Td>
                  <Td className="text-right text-xs">
                    {v.completeness ? (
                      <Link href={`/projects/${project.id}/variants/${v.id}?tab=completeness`} className="hover:underline" title="High / medium / low priority issues">
                        <span className="text-red-700">{v.completeness.byPriority.high} high</span> · {v.completeness.byPriority.medium} med · {v.completeness.byPriority.low} low
                      </Link>
                    ) : '–'}
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-gray-500">t CO₂e = tonnes of CO₂ equivalent; lower is better. Coverage = share of bill-of-quantities lines included in the total (below 100 % means some materials still need an EPD; open the variant to see why). Module D is reported separately and never added. {includeBiogenic ? 'Values are GWP-total (biogenic carbon included).' : 'Biogenic carbon is excluded (GWP-fossil + GWP-luluc) where the EPD declares the split; other lines use GWP-total.'}</p>
      </section>

      {ready.length >= 1 && (
        <section className="rounded-xl border bg-white p-4">
          <h2 className="text-lg font-medium text-gray-900">Comparison by <Term k="stages">life-cycle stage</Term></h2>
          <p className="text-xs text-gray-500">Each group of bars is one phase of the building&apos;s life; each colour is one variant. Shorter bars mean less carbon.</p>
          <div className="mt-2"><BiogenicToggle on={includeBiogenic} /></div>
          {!ent.allStages && <Banner tone="blue">Free plan: only A1–A3 is shown. Studio shows A4–C4 and D.</Banner>}
          <Suspense fallback={<ComparisonChart data={chartData} variants={ready.map((v) => v.name)} />}>
            <UncertaintyComparison variants={ready.map((v) => ({ id: v.id, name: v.name, lines: v.lines!, quantitySources: v.quantitySources }))} groups={groups} allStages={ent.allStages} />
          </Suspense>
          {ready.length > 4 && <p className="text-xs text-gray-500">The chart shows the first 4 variants; the table lists all.</p>}
        </section>
      )}

      {ready.length >= 2 && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4">
          <div>
            <h2 className="text-lg font-medium text-gray-900">Whole-life carbon over time</h2>
            <p className="text-sm text-gray-600">Add each variant&apos;s annual energy use and replacements to see which one is lower after 20, 30 or 50 years, and when it breaks even.</p>
          </div>
          <Link href={`/projects/${project.id}/whole-life`} className="rounded-full bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700">
            Compare over time
          </Link>
        </section>
      )}

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4">
        <div>
          <h2 className="text-lg font-medium text-gray-900">Certification readiness (LEED v5)</h2>
          <p className="text-sm text-gray-600">See which LEED criteria your data supports, which prerequisites are open, and what to do next. Embodied carbon is assessed from this project&apos;s calculations.</p>
        </div>
        <Link href={`/projects/${project.id}/certification`} className="rounded-full bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700">
          Open certification
        </Link>
      </section>

      {variants.length > 0 && <AddVariantForm projectId={project.id} remaining={ent.maxVariants - variants.length} />}
    </main>
  );
}
