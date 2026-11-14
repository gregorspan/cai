import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handle, HttpError } from '@/lib/auth/team';
import { routeContext, parseBody } from '@/lib/certification/http';
import { loadAssessment } from '@/lib/certification/service';
import { AnswerRejected, askCertification } from '@/lib/certification/assistant';

export const maxDuration = 120;

const schema = z.object({ question: z.string().min(3).max(1000) });

/** Certification assistant: answers from the computed assessment; numbers and criterion codes are checked in code. */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { project, ent, row } = await routeContext(params);
  const { question } = parseBody(schema, await req.json());
  const ctx = await loadAssessment(project, row!, ent.allStages);
  try {
    const answer = await askCertification(ctx.assessment, question);
    const actions = ctx.assessment.actions.filter((a) => answer.action_keys.includes(a.key));
    return NextResponse.json({ ...answer, actions });
  } catch (e) {
    if (e instanceof AnswerRejected) throw new HttpError(422, e.message);
    throw e;
  }
});
