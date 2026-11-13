import { NextResponse } from 'next/server';
import { z } from 'zod';
import { HttpError, handle, parseId, requireProject, requireTeam } from '@/lib/auth/team';
import { getEntitlements } from '@/lib/entitlements';
import { compareWholeLife, computeWholeLife, wholeLifeInputFromResult } from '@/lib/calc/wholelife';
import { MAX_PERIOD } from '@/lib/calc/wholelife-config';
import { loadWholeLifeVariants } from '@/lib/wholelife/load';
import { comparisonFacts, explainComparison, unsupportedNumbers } from '@/lib/wholelife/explain';

const bodySchema = z.object({
  a_id: z.number().int().positive(),
  b_id: z.number().int().positive(),
  period_years: z.number().int().min(1).max(MAX_PERIOD),
  service_life_overrides: z.record(z.string().max(40), z.number().int().min(1).max(MAX_PERIOD).nullable()).default({}),
});

/**
 * LLM explanation of a whole-life comparison. The numbers are recomputed here from the stored
 * data with the same pure engine the page uses; the request only names the variants and assumptions.
 */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const project = await requireProject(teamId, parseId((await params).id));
  const body = bodySchema.parse(await req.json());
  const ent = await getEntitlements(teamId);
  const data = await loadWholeLifeVariants(project.id, ent.allStages);
  const va = data.find((v) => v.id === body.a_id);
  const vb = data.find((v) => v.id === body.b_id);
  if (!va || !vb || va.id === vb.id) throw new HttpError(400, 'Pick two different ready variants of this project');
  const a = computeWholeLife(wholeLifeInputFromResult(va, body.service_life_overrides), body.period_years);
  const b = computeWholeLife(wholeLifeInputFromResult(vb, body.service_life_overrides), body.period_years);
  const comparison = compareWholeLife(a, b);
  const facts = comparisonFacts(comparison, a, b);
  const explanation = await explainComparison(facts);
  return NextResponse.json({ explanation, unsupported_numbers: unsupportedNumbers(explanation, facts), summary: comparison.summary });
});
