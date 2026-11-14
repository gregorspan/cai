import { z } from 'zod';
import { callTool, type ToolSpec } from '@/lib/ai/llm';
import type { Assessment } from './assess';
import { ALIGNMENT_LABELS } from './taxonomy';
import { OBJECTIVES, QUALITY_LABELS, type MetricRow, type TradeOff } from './dashboard';

/**
 * Investor-friendly explanation of the integrated scenario comparison (#62). Every number comes
 * from the deterministic assessments, pre-formatted in `facts`; the model only explains them.
 * Numbers in the answer that are not in the facts are returned by `unsupportedNumbers`.
 */

const fmt = (n: number, d: number) => n.toFixed(d);

export function dashboardFacts(rows: MetricRow[], assessments: Assessment[], focus: string[], trade: TradeOff | null) {
  return {
    focus_objectives: focus.length ? OBJECTIVES.filter((o) => focus.includes(o.key)).map((o) => o.title) : 'all objectives',
    scenarios: assessments.map((a) => ({
      name: a.scenario.name,
      eu_taxonomy_7_1: `${ALIGNMENT_LABELS[a.taxonomy.alignment]} – ${a.taxonomy.summary}`,
    })),
    metrics: rows
      .filter((r) => !focus.length || r.def.objectives.some((o) => focus.includes(o)))
      .map((r) => ({
        metric: `${r.def.label} (${r.def.unit}, ${r.def.better} is better)`,
        values: r.values.map((v) => `${v.name}: ${v.value === null ? 'missing' : `${fmt(v.value, r.def.digits)} (${QUALITY_LABELS[v.quality]})`}`),
        comparison: r.explanation ?? 'not comparable (fewer than two values)',
      })),
    trade_off: trade
      ? { [`${trade.a}_better_on`]: trade.aBetter, [`${trade.b}_better_on`]: trade.bBetter, neb_conflict: trade.nebConflict ?? 'none detected' }
      : 'not available',
    rules: 'Preliminary assessment; no official Taxonomy, Level(s) or NEB verification. No overall score exists.',
  };
}

const schema = z.object({
  summary: z.string().min(1).max(2000),
  strengths: z.array(z.string().min(1).max(300)).max(6),
  risks: z.array(z.string().min(1).max(300)).max(6),
  missing_information: z.array(z.string().min(1).max(300)).max(8),
});
export type DashboardExplanation = z.infer<typeof schema>;

const list = { type: 'array', items: { type: 'string' } };
const tool: ToolSpec<DashboardExplanation> = {
  name: 'explain_scenarios',
  description: 'Explain a computed sustainability comparison of building scenarios to a real-estate investor.',
  inputSchema: {
    type: 'object',
    properties: {
      summary: { type: 'string', description: 'Which scenario performs better on the chosen objectives and why, in 3–5 plain sentences.' },
      strengths: { ...list, description: 'Main advantages, each tied to a metric in the facts.' },
      risks: { ...list, description: 'Trade-offs, regulatory or transition risks shown by the facts.' },
      missing_information: { ...list, description: 'Missing indicators that limit the conclusion.' },
    },
    required: ['summary', 'strengths', 'risks', 'missing_information'],
    additionalProperties: false,
  },
  schema,
};

const SYSTEM = `You explain a sustainability comparison of building scenarios that deterministic calculations have already produced.
Rules:
- Use only numbers that appear in the facts, written exactly as given. Never compute, estimate or invent numbers.
- A metric marked "missing" is unknown: say so, never guess it.
- Never claim Taxonomy alignment, Level(s) certification or NEB compliance; results are preliminary.
- Do not create an overall score. Audience: investors; plain language, no marketing tone.`;

export async function explainDashboard(facts: ReturnType<typeof dashboardFacts>, call: typeof callTool = callTool): Promise<DashboardExplanation> {
  return call({ system: SYSTEM, tool, effort: 'low', maxTokens: 3000, content: `Facts (JSON):\n${JSON.stringify(facts, null, 2)}` });
}

/** Numbers in the answer that do not occur in the facts (labels like 7.1, 1.2, EN 15978 are allowed). */
export function unsupportedNumbers(answer: DashboardExplanation, facts: unknown): string[] {
  const known = new Set((JSON.stringify(facts).match(/-?\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n))));
  const text = [answer.summary, ...answer.strengths, ...answer.risks, ...answer.missing_information].join(' ');
  const found = (text.replace(/(\d),(\d{3})/g, '$1$2').match(/-?\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n)));
  const labels = new Set(['1', '2', '3', '4', '5', '6', '7', '7.1', '1.1', '1.2', '2050', '2030', '2028', '15978', '15804', '20887', '16798']);
  return [...new Set(found.filter((n) => !known.has(n) && !known.has(String(Math.abs(Number(n)))) && !labels.has(n)))];
}
