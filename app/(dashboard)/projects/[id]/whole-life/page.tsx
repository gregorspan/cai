import Link from 'next/link';
import { and, eq } from 'drizzle-orm';
import { notFound } from 'next/navigation';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { pageTeam } from '@/lib/views';
import { loadWholeLifeVariants } from '@/lib/wholelife/load';
import { Banner } from '@/components/carbon/ui';
import { Intro, Term } from '@/components/carbon/term';
import { WholeLifeClient } from './whole-life-client';

export const dynamic = 'force-dynamic';

export default async function WholeLifePage({ params }: { params: Promise<{ id: string }> }) {
  const { teamId, ent } = await pageTeam();
  const projectId = Number((await params).id);
  if (!Number.isInteger(projectId) || projectId <= 0) notFound();
  const [project] = await db.select().from(projects).where(and(eq(projects.id, projectId), eq(projects.teamId, teamId)));
  if (!project) notFound();
  const variants = await loadWholeLifeVariants(project.id, ent.allStages);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 space-y-6">
      <div>
        <Link href={`/projects/${project.id}`} className="text-sm text-gray-500 hover:underline">← {project.name}</Link>
        <h1 className="mt-1 text-2xl font-semibold text-gray-900">Whole-life carbon over time</h1>
        <p className="text-sm text-gray-600">Which variant is lower after 20, 30 or 50 years, and when does it pay back?</p>
      </div>
      <Intro>
        Starting from each <Term k="variant">variant</Term>&apos;s <Term k="embodied">embodied carbon</Term>, the app adds the carbon of the
        energy used to run the building every year and of components replaced at the end of their service life. Enter each variant&apos;s
        expected annual energy use below. Every number here is calculated by plain, tested code; the optional AI text only explains it.
      </Intro>
      {!ent.allStages && (
        <Banner tone="blue">Free plan: embodied carbon and replacements use A1–A3 only. Studio adds A4–A5 and end of life (C1–C4) where the EPDs declare them.</Banner>
      )}
      {variants.length < 2 ? (
        <Banner>Whole-life comparison needs at least two variants with results. This project has {variants.length}.</Banner>
      ) : (
        <WholeLifeClient projectId={project.id} variants={variants} />
      )}
    </main>
  );
}
