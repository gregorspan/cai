import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { teamMembers, type Project } from '@/lib/db/schema';
import { Banner } from '@/components/carbon/ui';
import { SOURCES } from '@/lib/certification/breeam/catalog';
import { findBreeam, historyOfBreeam, linkableEvidence, listBreeamEvidence, loadBreeam } from '@/lib/certification/breeam/service';
import { BreeamDashboard, StartBreeam, type BreeamProps } from './breeam-client';

/** Server part of the BREEAM Materials tab: loads the assessment and renders the dashboard. */
export async function BreeamTab({ project, userId, teamId, allStages }: { project: Project; userId: number; teamId: number; allStages: boolean }) {
  const row = await findBreeam(project.id);
  if (!row) return <StartBreeam projectId={project.id} />;
  const [ctx, evidence, linkable, history, [member]] = await Promise.all([
    loadBreeam(project, row, allStages),
    listBreeamEvidence(row.id),
    linkableEvidence(project.id, row.id),
    historyOfBreeam(row.id, 100),
    db.select({ role: teamMembers.role }).from(teamMembers).where(and(eq(teamMembers.userId, userId), eq(teamMembers.teamId, teamId))),
  ]);
  const props: BreeamProps = {
    projectId: project.id,
    isOwner: member?.role === 'owner',
    allStages,
    settings: { designVariantId: row.designVariantId, baselineVariantId: row.baselineVariantId, isDemo: row.isDemo },
    variants: ctx.variants,
    overview: ctx.overview,
    evidence: evidence.map((e) => ({
      id: e.id,
      criterionCode: e.criterionCode,
      requirementId: e.requirementId,
      evidenceType: e.evidenceType,
      filename: e.filename,
      sizeBytes: e.sizeBytes,
      sha256: e.sha256,
      declaration: e.declaration,
      verification: e.verification,
      reviewNote: e.reviewNote,
      linkedFrom: ((e.extractedValues as { linkedFrom?: { assessmentId: number; evidenceId: number; criterionCode: string } } | null)?.linkedFrom) ?? null,
      createdAt: e.createdAt.toISOString(),
    })),
    linkable: linkable.map((l) => ({ id: l.id, criterionCode: l.criterionCode, filename: l.filename, schemeId: l.schemeId })),
    history: history.map((h) => ({ id: h.id, criterionCode: h.criterionCode, event: h.event, detail: h.detail as Record<string, unknown>, createdAt: h.createdAt.toISOString() })),
    sources: Object.values(SOURCES),
  };
  return (
    <>
      {row.isDemo && <Banner tone="blue">Demo assessment: synthetic test data, not a real project assessment.</Banner>}
      <BreeamDashboard {...props} />
    </>
  );
}
