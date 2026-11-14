import { NextResponse } from 'next/server';
import { handle, HttpError } from '@/lib/auth/team';
import { breeamRoute } from '@/lib/certification/breeam/http';
import { loadBreeam } from '@/lib/certification/breeam/service';
import { renderBreeamXlsx, type BreeamReport } from '@/lib/certification/breeam/report';

export const maxDuration = 60;

/** BREEAM Materials readiness report: `?format=xlsx` (default) or `json`. Team-scoped. */
export const GET = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { project, ent, row } = await breeamRoute(params);
  const format = new URL(req.url).searchParams.get('format') ?? 'xlsx';
  if (format !== 'xlsx' && format !== 'json') throw new HttpError(400, 'format must be xlsx or json');
  const ctx = await loadBreeam(project, row!, ent.allStages);
  const report: BreeamReport = { generatedAt: new Date().toISOString(), project: { name: project.name }, isDemo: row!.isDemo, overview: ctx.overview };
  if (format === 'json') return NextResponse.json(report);
  const safe = project.name.replace(/[^\w\- ]/g, '_').slice(0, 60) || 'project';
  return new Response(new Uint8Array(renderBreeamXlsx(report)), {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="${safe} - BREEAM Materials readiness.xlsx"`,
      'cache-control': 'private, no-store',
    },
  });
});
