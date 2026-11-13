import { NextResponse } from 'next/server';
import { handle, HttpError, parseId, requireTeam, requireVariant } from '@/lib/auth/team';
import { getEntitlements } from '@/lib/entitlements';
import { LlmToolError } from '@/lib/ai/llm';
import { assessLatest } from '@/lib/completeness/service';
import { explainAssessment, ExplanationRejected } from '@/lib/completeness/explain';

export const maxDuration = 60;

/**
 * Plain-language explanation of the missing-data assessment (#23). Issues, ranges and priorities
 * are computed in code; Gemini only explains them, and an answer with numbers that are not in the
 * data is rejected.
 */
export const POST = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { variant } = await requireVariant(teamId, parseId((await params).id));
  const { allStages } = await getEntitlements(teamId);
  const assessment = await assessLatest(variant, allStages);
  if (!assessment.issues.length) return NextResponse.json({ summary: 'No missing data was detected.', next_steps: [] });
  try {
    return NextResponse.json(await explainAssessment(assessment));
  } catch (e) {
    if (e instanceof ExplanationRejected) throw new HttpError(422, e.message);
    if (e instanceof LlmToolError) throw new HttpError(502, e.message);
    throw e;
  }
});
