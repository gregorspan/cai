import { NextResponse } from 'next/server';
import { z } from 'zod';
import { HttpError, handle, parseId, requireProject, requireTeam } from '@/lib/auth/team';
import { getEntitlements } from '@/lib/entitlements';
import { assessScenario } from '@/lib/sustainability/assess';
import { metricRows, tradeOff } from '@/lib/sustainability/dashboard';
import { dashboardFacts, explainDashboard, unsupportedNumbers } from '@/lib/sustainability/explain';
import { loadSustainability } from '@/lib/sustainability/load';

const bodySchema = z.object({
  a_id: z.number().int().positive(),
  b_id: z.number().int().positive().nullable().optional(),
  focus: z.array(z.string().max(20)).max(20).default([]),
});

/**
 * Investor explanation of the scenario dashboard. Numbers are recomputed here from stored data with
 * the same pure code the page uses; the request only names the scenarios and the focus.
 */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const project = await requireProject(teamId, parseId((await params).id));
  const body = bodySchema.parse(await req.json());
  const ent = await getEntitlements(teamId);
  const { project: ctx, scenarios } = await loadSustainability(project.id, ent.allStages);
  if (!scenarios.some((s) => s.id === body.a_id)) throw new HttpError(400, 'Pick a ready variant of this project');
  const year = new Date().getFullYear();
  const assessments = scenarios.map((s) => assessScenario(ctx, s, year));
  const rows = metricRows(assessments, ctx);
  const trade = body.b_id && body.b_id !== body.a_id ? tradeOff(rows, body.a_id, body.b_id) : null;
  const facts = dashboardFacts(rows, assessments, body.focus, trade);
  const explanation = await explainDashboard(facts);
  return NextResponse.json({ explanation, unsupported_numbers: unsupportedNumbers(explanation, facts) });
});
