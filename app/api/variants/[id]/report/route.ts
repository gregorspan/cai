import { cookies } from 'next/headers';
import { handle, HttpError, parseId, requireTeam, requireVariant } from '@/lib/auth/team';
import { getEntitlements } from '@/lib/entitlements';
import { UNCERTAINTY_COOKIE, uncertaintyFromCookie } from '@/lib/calc/uncertainty';
import { assertReportExport, loadReportModel } from '@/lib/report/service';
import { renderReportPdf } from '@/lib/report/pdf';
import { renderReportXlsx } from '@/lib/report/xlsx';
import { reportFilename } from '@/lib/report/filename';

export const maxDuration = 120;

const TYPES = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;

/**
 * EPBD-style report of the latest version of a variant (#12): `?format=pdf` (default) or `xlsx`.
 * Team-scoped and Studio only. Backed by a carbon receipt: the latest one if it still matches the
 * calculation, otherwise a new one is created.
 */
export const GET = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { variant, project } = await requireVariant(teamId, parseId((await params).id));
  assertReportExport(await getEntitlements(teamId));
  const format = new URL(req.url).searchParams.get('format') ?? 'pdf';
  if (format !== 'pdf' && format !== 'xlsx') throw new HttpError(400, 'format must be pdf or xlsx');
  if (variant.status !== 'ready') throw new HttpError(409, 'Finish matching before exporting a report');

  const model = await loadReportModel({
    teamId,
    variantId: variant.id,
    project: { name: project.name, buildingType: project.buildingType, gfaM2: project.gfaM2 },
    variant: { name: variant.name, boqFilename: variant.boqFilename, ifcFilename: variant.ifcFilename },
    uncertainty: uncertaintyFromCookie((await cookies()).get(UNCERTAINTY_COOKIE)?.value),
  });
  const body = format === 'pdf' ? await renderReportPdf(model) : renderReportXlsx(model);
  return new Response(new Uint8Array(body), {
    headers: {
      'content-type': TYPES[format],
      'content-disposition': `attachment; filename="${reportFilename(project.name, variant.name, format)}"`,
      'cache-control': 'private, no-store',
    },
  });
});
