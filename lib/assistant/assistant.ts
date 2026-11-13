/**
 * AI assistant grounded in the ledger (issue #11). The LLM finds and explains; the tools in
 * `./tools.ts` calculate. After the model answers, `checkGrounding` verifies in code that every
 * number came from a tool result and every sentence with a number cites a line item, EPD or
 * variant. A failing answer is sent back once with the problems listed; if it still fails, it is
 * returned flagged so the UI marks the unverified numbers.
 */
import { z } from 'zod';
import type { Content } from '@google/genai';
import { runToolLoop, type GenerateFn } from '@/lib/ai/llm';
import { CITATION_RE, checkGrounding, type GroundingReport } from './grounding';
import { TOOL_DECLARATIONS, createToolbox, type AssistantData, type Citation, type ToolContext } from './tools';

export const chatRequestSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().trim().min(1).max(4000) }))
    .min(1)
    .max(30)
    .refine((m) => m[m.length - 1].role === 'user', 'The last message must be the user\'s question'),
});
export type ChatMessage = z.infer<typeof chatRequestSchema>['messages'][number];

export const SYSTEM_PROMPT = `You are the CarbonArchitect assistant on a building variant's page. You explain the embodied-carbon calculation (kg CO2e per life-cycle stage, from EPDs) to architects.

Rules, in order of importance:
1. Never estimate, compute or recall a GWP or kg CO2e value yourself. Every number you write must appear in a tool result of this conversation turn (you may round it, or give kg as tonnes). Do not add, subtract or divide numbers; if a sum, difference or share is not in a tool result, say it is not in the ledger.
2. After every sentence that contains a number, cite where it comes from with a token exactly like [[line:123]], [[epd:45]] or [[variant:6]], using the "ref" values from tool results. Put the token before the full stop. Never cite a ref no tool returned.
3. If a value is not in the ledger (no line, no EPD, stage not declared, line not counted), say so plainly instead of guessing.
4. "What if" questions: use run_optimizer for lower-carbon swaps. It only proposes; nothing is saved until the user clicks Apply. If no tool can answer the what-if (for example a material the optimizer did not propose), say so.
5. Call tools again for numbers from earlier messages; earlier answers are not a source.
6. Answer in the user's language, briefly. Write numbers like 12,345.6 (comma for thousands, point for decimals). Write small counts as words. Do not use numbered lists.`;

export type ApplyProposal = {
  savedKg: number;
  achievedPct: number;
  swaps: { materialText: string; lineItemIds: number[]; quarryProductId: number; savedKg: number; alternative: string }[];
};

export type AssistantAnswer = {
  answer: string;
  /** citations used in the answer, keyed by ref ("line:12") */
  citations: Record<string, Citation>;
  grounding: GroundingReport;
  /** true when the first answer failed the check and the model was asked to correct it */
  corrected: boolean;
  toolCalls: { name: string; args: Record<string, unknown> }[];
  /** the optimizer's what-if proposal, applied only when the user clicks Apply */
  proposal: ApplyProposal | null;
};

function correctionNote(r: GroundingReport): string {
  const lines = ['Your answer failed the citation check. Rewrite it following the rules.'];
  if (r.ungrounded.length) lines.push(`These numbers are in no tool result: ${r.ungrounded.join(', ')}. Remove them or call a tool that returns them.`);
  if (r.uncited.length) lines.push(`These sentences have a number but no [[line:…]], [[epd:…]] or [[variant:…]] citation: ${r.uncited.map((s) => `"${s.trim()}"`).join(' ')}`);
  if (r.unknownRefs.length) lines.push(`These citations were not returned by any tool: ${r.unknownRefs.join(', ')}.`);
  return lines.join('\n');
}

export async function askAssistant(opts: {
  ctx: ToolContext;
  data: AssistantData;
  messages: ChatMessage[];
  generate?: GenerateFn;
}): Promise<AssistantAnswer> {
  const toolbox = createToolbox(opts.ctx, opts.data);
  const history = opts.messages.slice(-12);
  while (history.length && history[0].role !== 'user') history.shift();
  const contents: Content[] = history.map((m) => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: m.text }] }));
  const base = { system: SYSTEM_PROMPT, tools: TOOL_DECLARATIONS, execute: toolbox.execute, generate: opts.generate };

  const toolCalls: AssistantAnswer['toolCalls'] = [];
  let run = await runToolLoop({ ...base, contents, maxSteps: 8 });
  toolCalls.push(...run.calls);
  let grounding = checkGrounding(run.text, toolbox.results());
  let corrected = false;
  if (!grounding.ok) {
    corrected = true;
    run = await runToolLoop({ ...base, contents: [...run.contents, { role: 'user', parts: [{ text: correctionNote(grounding) }] }], maxSteps: 4 });
    toolCalls.push(...run.calls);
    grounding = checkGrounding(run.text, toolbox.results());
  }

  const all = toolbox.citations();
  const citations: Record<string, Citation> = {};
  for (const m of run.text.matchAll(new RegExp(CITATION_RE.source, 'g'))) {
    const c = all.get(`${m[1]}:${m[2]}`);
    if (c) citations[c.ref] = c;
  }
  const p = toolbox.proposal();
  const proposal: ApplyProposal | null = p
    ? {
        savedKg: p.savedKg,
        achievedPct: p.achievedPct,
        swaps: p.swaps
          .filter((s) => s.alternative.quarryProductId !== null)
          .map((s) => ({ materialText: s.materialText, lineItemIds: s.lineItemIds, quarryProductId: s.alternative.quarryProductId!, savedKg: s.savedKg, alternative: s.alternative.productName })),
      }
    : null;
  return { answer: run.text, citations, grounding, corrected, toolCalls, proposal };
}
