import Link from 'next/link';
import { and, eq } from 'drizzle-orm';
import { notFound } from 'next/navigation';
import { db } from '@/lib/db/drizzle';
import { projects, teamMembers } from '@/lib/db/schema';
import { pageTeam } from '@/lib/views';
import { Banner } from '@/components/carbon/ui';
import { SYSTEMS } from '@/lib/certification/catalogs';
import { findAssessment, historyOf, listEvidence, loadAssessment } from '@/lib/certification/service';
import { CertificationDashboard, StartAssessment, type DashboardProps } from './certification-client';
import { BreeamTab } from './breeam/breeam-page';

export const dynamic = 'force-dynamic';

export default async function CertificationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ scheme?: string }> }) {
  const { user, teamId, ent } = await pageTeam();
  const [project] = await db.select().from(projects).where(and(eq(projects.id, Number((await params).id)), eq(projects.teamId, teamId)));
  if (!project) notFound();
  const scheme = (await searchParams).scheme === 'breeam' ? 'breeam' : 'leed';

  const header = (
    <div>
      <Link href={`/projects/${project.id}`} className="text-sm text-gray-500 hover:underline">← {project.name}</Link>
      <h1 className="mt-1 text-2xl font-semibold text-gray-900">Certification readiness</h1>
      <p className="max-w-3xl text-sm text-gray-600">
        Which certification criteria your project data already supports, what is missing, and which actions improve readiness. This is an internal readiness
        assessment, not an official certification or review.
      </p>
      <nav className="mt-4 flex gap-1 border-b" aria-label="Certification system">
        {(
          [
            ['leed', 'LEED v5 BD+C', `/projects/${project.id}/certification`],
            ['breeam', 'BREEAM Materials (research preview)', `/projects/${project.id}/certification?scheme=breeam`],
          ] as const
        ).map(([key, label, href]) => (
          <Link key={key} href={href} aria-current={scheme === key ? 'page' : undefined} className={`-mb-px border-b-2 px-4 py-2 text-sm ${scheme === key ? 'border-gray-900 font-medium text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );

  if (scheme === 'breeam') {
    return (
      <main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8">
        {header}
        <BreeamTab project={project} userId={user.id} teamId={teamId} allStages={ent.allStages} />
      </main>
    );
  }

  const row = await findAssessment(project.id);
  if (!row) {
    return (
      <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
        {header}
        <StartAssessment projectId={project.id} systems={SYSTEMS} />
      </main>
    );
  }

  const [ctx, evidence, history, [member]] = await Promise.all([
    loadAssessment(project, row, ent.allStages),
    listEvidence(row.id),
    historyOf(row.id, 100),
    db.select({ role: teamMembers.role }).from(teamMembers).where(and(eq(teamMembers.userId, user.id), eq(teamMembers.teamId, teamId))),
  ]);

  const props: DashboardProps = {
    projectId: project.id,
    projectName: project.name,
    isOwner: member?.role === 'owner',
    allStages: ent.allStages,
    settings: {
      targetLevel: row.targetLevel,
      designVariantId: row.designVariantId,
      baselineVariantId: row.baselineVariantId,
      isDemo: row.isDemo,
      catalogVersion: ctx.scheme.catalogVersion,
      storedCatalogVersion: row.catalogVersion,
    },
    variants: ctx.variants,
    assessment: ctx.assessment,
    actionStates: Object.fromEntries([...ctx.actionStates].map(([k, v]) => [k, v.status])),
    evidence: evidence.map((e) => ({
      id: e.id,
      criterionCode: e.criterionCode,
      requirementId: e.requirementId,
      evidenceType: e.evidenceType,
      filename: e.filename,
      sizeBytes: e.sizeBytes,
      sha256: e.sha256,
      verification: e.verification,
      declaration: e.declaration,
      extractedValues: (e.extractedValues as Record<string, unknown> | null) ?? null,
      reviewNote: e.reviewNote,
      createdAt: e.createdAt.toISOString(),
    })),
    history: history.map((h) => ({ id: h.id, criterionCode: h.criterionCode, event: h.event, detail: h.detail as Record<string, unknown>, createdAt: h.createdAt.toISOString() })),
  };

  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8">
      {header}
      {row.isDemo && <Banner tone="blue">Demo assessment: test data, not a real project assessment.</Banner>}
      <CertificationDashboard {...props} />
    </main>
  );
}
