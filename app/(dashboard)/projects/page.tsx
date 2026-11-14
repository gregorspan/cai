import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { pageTeam, projectsForTeam } from '@/lib/views';
import { NewProjectForm } from './new-project-form';
import { StatusChip } from '@/components/carbon/ui';
import { Intro, Term } from '@/components/carbon/term';

export const dynamic = 'force-dynamic';

export default async function ProjectsPage() {
  const { teamId, ent } = await pageTeam();
  const projects = await projectsForTeam(teamId);
  const canCreate = projects.length < ent.maxProjects;
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <div className="flex items-start justify-between gap-6">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Projects</h1>
          <p className="mt-1 text-sm text-gray-600">Each project is one building. It holds <Term k="variant">variants</Term> (design options) you can compare side by side.</p>
        </div>
        <span className="text-xs text-gray-500">Plan: <b className="uppercase">{ent.plan}</b></span>
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
        <ul className="space-y-3">
          {projects.length === 0 && (
            <li className="space-y-3">
              <Intro>
                <b>Start here.</b> 1. Create a project for your building (form on the right). 2. Upload its <Term k="boq">bill of quantities</Term> and,
                if you have it, the <Term k="ifc">IFC model</Term>. 3. The app finds an <Term k="epd">EPD</Term> for every material and calculates the{' '}
                <Term k="embodied">embodied carbon</Term>.
              </Intro>
              <div className="rounded-xl border border-dashed p-8 text-center text-sm text-gray-500">No projects yet.</div>
            </li>
          )}
          {projects.map((p) => (
            <li key={p.id}>
              <Link href={`/projects/${p.id}`} className="flex items-center justify-between gap-4 rounded-xl border bg-white p-4 hover:border-gray-400">
                <div className="min-w-0">
                  <div className="font-medium text-gray-900">{p.name}</div>
                  <div className="truncate text-sm text-gray-500">
                    {p.buildingType ?? 'Building'}{p.gfaM2 ? ` · ${p.gfaM2} m²` : ''}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-3 text-sm text-gray-600">
                  {p.variants.some((v) => v.status !== 'ready') && <StatusChip status={p.variants.some((v) => v.status === 'error') ? 'error' : 'matching'} />}
                  <span>{p.variants.length} {p.variants.length === 1 ? 'variant' : 'variants'}</span>
                  <ChevronRight className="h-4 w-4 text-gray-400" aria-hidden />
                </div>
              </Link>
            </li>
          ))}
        </ul>
        <NewProjectForm canCreate={canCreate} />
      </div>
    </main>
  );
}
