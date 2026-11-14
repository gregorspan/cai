import Link from 'next/link';
import { and, eq } from 'drizzle-orm';
import { notFound } from 'next/navigation';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { pageTeam } from '@/lib/views';
import { Banner } from '@/components/carbon/ui';
import { loadSustainability } from '@/lib/sustainability/load';
import { SustainabilityClient } from './sustainability-client';
import { TABS, type TabKey } from './tabs';

export const dynamic = 'force-dynamic';

export default async function SustainabilityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { teamId, ent } = await pageTeam();
  const projectId = Number((await params).id);
  if (!Number.isInteger(projectId) || projectId <= 0) notFound();
  const [project] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.teamId, teamId)));
  if (!project) notFound();
  const { project: ctx, scenarios } = await loadSustainability(project.id, ent.allStages);
  const requested = (await searchParams).tab;
  const tab: TabKey = TABS.some((t) => t.key === requested) ? (requested as TabKey) : 'overview';

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
      <div>
        <Link href={`/projects/${ctx.id}`} className="text-sm text-gray-500 hover:underline">← {ctx.name}</Link>
        <h1 className="mt-1 text-2xl font-semibold text-gray-900">Sustainability</h1>
        <p className="max-w-3xl text-sm text-gray-600">
          Your carbon results extended with EU frameworks, energy, comfort and circularity, per variant. Preliminary self-assessment: not an official Taxonomy, Level(s) or NEB verification.
        </p>
      </div>
      {scenarios.length === 0 ? (
        <Banner>This page needs at least one variant with results. Add a variant on the project page first.</Banner>
      ) : (
        <SustainabilityClient project={ctx} scenarios={scenarios} initialTab={tab} year={new Date().getFullYear()} allStages={ent.allStages} />
      )}
    </main>
  );
}
