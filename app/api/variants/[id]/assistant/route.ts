import { NextResponse } from 'next/server';
import { HttpError, handle, parseId, requireTeam, requireVariant } from '@/lib/auth/team';
import { getEntitlements } from '@/lib/entitlements';
import { optionalEnv } from '@/lib/env';
import { askAssistant, chatRequestSchema } from '@/lib/assistant/assistant';
import { dbAssistantData } from '@/lib/assistant/data';
import { LlmToolError } from '@/lib/ai/llm';

// run_optimizer searches Quarry and can take minutes, like /optimize.
export const maxDuration = 300;

/**
 * One chat turn. The chat history lives in the browser and is sent with every question; nothing
 * is stored and no tool writes. Applying an optimizer proposal goes through /apply-swaps.
 */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { variant } = await requireVariant(teamId, parseId((await params).id));
  if (!optionalEnv('GEMINI_API_KEY')) throw new HttpError(503, 'The assistant needs GEMINI_API_KEY.');
  const parsed = chatRequestSchema.safeParse(await req.json());
  if (!parsed.success) throw new HttpError(400, parsed.error.errors[0]?.message ?? 'Invalid request');
  const ent = await getEntitlements(teamId);
  try {
    const answer = await askAssistant({
      ctx: { teamId, variantId: variant.id, allStages: ent.allStages, optimizer: ent.optimizer },
      data: dbAssistantData,
      messages: parsed.data.messages,
    });
    return NextResponse.json(answer);
  } catch (e) {
    if (e instanceof LlmToolError) throw new HttpError(502, e.message);
    throw e;
  }
});
