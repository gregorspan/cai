import { z } from 'zod';
import { callTool, type ToolSpec } from '@/lib/ai/llm';
import type { Assessment, Issue } from './detect';

/**
 * Optional LLM explanation of the missing-data assessment (#23, part 7). The model receives the
 * computed issues and may only explain and order them. It must not produce quantities, factors,
 * service lives or estimates: every number in its answer has to appear in the input, otherwise
 * the answer is rejected (`inventedNumbers`).
 */

const explainSchema = z.object({
  summary: z.string().min(1).max(1500),
  next_steps: z.array(z.object({ issue_id: z.string(), text: z.string().min(1).max(500) })).max(10),
});
export type Explanation = z.infer<typeof explainSchema>;

export const explainTool: ToolSpec<Explanation> = {
  name: 'explain_missing_data',
  description: 'Explain the data gaps of a building carbon assessment in plain language and list the most useful next steps, using only the issues provided.',
  inputSchema: {
    type: 'object',
    properties: {
      summary: { type: 'string', description: 'Two to four sentences: how reliable the total is, and what matters most. Only numbers that appear in the input.' },
      next_steps: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            issue_id: { type: 'string', description: 'The id of the issue this step resolves, copied from the input.' },
            text: { type: 'string', description: 'What to do and where to find the data. Never state a value for the missing data.' },
          },
          required: ['issue_id', 'text'],
          additionalProperties: false,
        },
      },
    },
    required: ['summary', 'next_steps'],
    additionalProperties: false,
  },
  schema: explainSchema,
};

const SYSTEM = `You explain gaps in a building's embodied-carbon assessment to an architect.
You receive issues that were detected and prioritised by a calculation engine.
Rules: do not invent quantities, densities, thicknesses, GWP factors, service lives or energy values.
Do not estimate anything. Use only numbers that appear in the input. "unknown" impact means it cannot be estimated, not that it is small.
Order next steps by priority (high first) and keep them practical.`;

/** Compact, deterministic payload for the model (top issues only). */
export function explainPayload(a: Assessment, maxIssues = 25) {
  const s = a.summary;
  const r = (n: number) => Math.round(n);
  return {
    summary: {
      lines_counted: `${s.lines.included}/${s.lines.total}`,
      elements_assessed: `${s.elements.assessed}/${s.elements.total} (${s.elements.source})`,
      counted_kg_a1a3: r(s.gwp.countedKg),
      verified_kg: r(s.gwp.verifiedKg),
      assumed_kg: r(s.gwp.assumedKg),
      estimated_missing_kg: s.gwp.estimatedMissing.items ? [r(s.gwp.estimatedMissing.lowKg), r(s.gwp.estimatedMissing.highKg)] : null,
      unknown_items: s.gwp.unknownItems,
      priorities: s.byPriority,
      long_term: s.longTerm.note,
      complete: s.complete,
    },
    issues: a.issues.slice(0, maxIssues).map((i: Issue) => ({
      id: i.id,
      priority: i.priority,
      type: i.code,
      affects: i.scope.kind === 'line' ? `row ${i.scope.rowIndex}: ${i.scope.material}${i.scope.elementType ? ` (${i.scope.elementType})` : ''}` : i.scope.kind === 'element' ? `${i.scope.ifcType} ${i.scope.label}` : 'whole building',
      missing: i.advice.missing,
      detail: i.detail,
      impact_kg: i.impact.kind === 'range' ? [r(i.impact.lowKg), r(i.impact.highKg)] : 'unknown',
      where_to_get_it: i.advice.where,
    })),
  };
}

const NUM = /-?\d+(?:[.,]\d+)*(?:\.\d+)?/g;
const norm = (s: string) => Number(s.replace(/,/g, ''));

/** Numbers in `text` that do not occur in `input` (ids and row numbers included in the input are allowed). */
export function inventedNumbers(text: string, input: string): string[] {
  const allowed = new Set((input.match(NUM) ?? []).map(norm));
  return [...new Set(text.match(NUM) ?? [])].filter((n) => {
    const v = norm(n);
    if (!Number.isFinite(v)) return false;
    // Small counting words ("2 steps", "top 3") are allowed.
    if (Number.isInteger(v) && Math.abs(v) <= 10) return false;
    return !allowed.has(v) && !allowed.has(Math.abs(v));
  });
}

export class ExplanationRejected extends Error {}

export async function explainAssessment(a: Assessment, call: typeof callTool = callTool): Promise<Explanation> {
  const payload = JSON.stringify(explainPayload(a));
  const out = await call({ system: SYSTEM, tool: explainTool, effort: 'low', maxTokens: 3000, content: `Assessment:\n${payload}` });
  const ids = new Set(a.issues.map((i) => i.id));
  const steps = out.next_steps.filter((s) => ids.has(s.issue_id));
  const bad = inventedNumbers([out.summary, ...steps.map((s) => s.text)].join('\n'), payload);
  if (bad.length) throw new ExplanationRejected(`The explanation contained numbers that are not in the data (${bad.slice(0, 5).join(', ')}), so it was discarded.`);
  return { summary: out.summary, next_steps: steps };
}
