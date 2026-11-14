import { handle, HttpError } from '@/lib/auth/team';
import { routeContext } from '@/lib/certification/http';
import { loadAssessment } from '@/lib/certification/service';
import { readinessFilename, renderReadinessPdf, renderReadinessXlsx, type ReadinessReport } from '@/lib/certification/report';

export const maxDuration = 120;

const TYPES = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } as const;

/** Certification readiness report: `?format=xlsx` (default) or `pdf`. Team-scoped. */
export const GET = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { project, ent, row } = await routeContext(params);
  const format = new URL(req.url).searchParams.get('format') ?? 'xlsx';
  if (format !== 'pdf' && format !== 'xlsx') throw new HttpError(400, 'format must be pdf or xlsx');
  const ctx = await loadAssessment(project, row!, ent.allStages);
  const report: ReadinessReport = {
    generatedAt: new Date().toISOString(),
    project: { name: project.name, buildingType: project.buildingType },
    scheme: ctx.scheme.name,
    catalogVersion: ctx.scheme.catalogVersion,
    edition: ctx.scheme.edition,
    isDemo: ctx.row.isDemo,
    target: ctx.assessment.forecast.target?.name ?? null,
    assessment: ctx.assessment,
    actionStates: Object.fromEntries([...ctx.actionStates].map(([k, v]) => [k, v.status])),
  };
  const body = format === 'pdf' ? renderReadinessPdf(report) : renderReadinessXlsx(report);
  return new Response(new Uint8Array(body), {
    headers: { 'content-type': TYPES[format], 'content-disposition': `attachment; filename="${readinessFilename(project.name, format)}"`, 'cache-control': 'private, no-store' },
  });
});
