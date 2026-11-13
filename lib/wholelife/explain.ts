import { z } from 'zod';
import { callTool, type ToolSpec } from '@/lib/ai/llm';
import type { Comparison, WholeLifeResult } from '@/lib/calc/wholelife';

/**
 * LLM explanation of a whole-life comparison (#16). Every number the LLM may use is computed by
 * lib/calc/wholelife.ts and handed over pre-formatted in `facts`; the model only explains. Numbers in
 * its answer that are not in the facts are listed by `unsupportedNumbers` and shown as a warning.
 */

const t = (kg: number) => `${(kg / 1000).toFixed(1)} t`;
const p = (n: number) => `${Math.round(n)}%`;

/** Pre-formatted facts for the prompt (tonnes with 1 decimal, whole percent, whole years). */
export function comparisonFacts(c: Comparison, a: WholeLifeResult, b: WholeLifeResult) {
  const variant = (r: WholeLifeResult) => ({
    name: r.name,
    initial_embodied_A1_A5: t(r.initialKg),
    annual_operational_B6: r.annualOperationalKg === null ? 'not entered' : `${t(r.annualOperationalKg)} per year`,
    replacements_B4_total: t(r.replacementKg),
    end_of_life_C1_C4: t(r.endOfLifeKg),
    total_after_period: t(r.totalKg),
    module_D_reported_separately: t(r.moduleDKg),
    replacement_events: r.events
      .filter((e) => e.kind === 'replacement')
      .map((e) => ({ year: e.year, total: t(e.kg), items: e.items.slice(0, 5).map((i) => `${i.label} (${i.category}): ${t(i.kg)}`) })),
    modules: r.modules.map((m) => `${m.module} ${m.label}: ${m.status} – ${m.note}`),
    missing_or_uncertain: r.missing,
  });
  return {
    study_period_years: c.periodYears,
    a: variant(a),
    b: variant(b),
    initial_difference_b_minus_a: `${t(c.initialDiffKg)}${c.initialDiffPct === null ? '' : ` (${p(c.initialDiffPct)})`}`,
    annual_operational_difference_b_minus_a: c.annualOperationalDiffKg === null ? 'not available' : `${t(c.annualOperationalDiffKg)} per year`,
    lower_after_period: c.lowerId === null ? 'tie' : c.lowerId === a.id ? a.name : b.name,
    savings: `${t(c.savingsKg)} (${p(c.savingsPct)} of the higher total)`,
    break_even_year: c.breakEvenYear ?? 'none',
    crossings: c.crossings.map((x) => ({ year: x.year, lower_after: x.newLeaderId === a.id ? a.name : b.name })),
    advantage_persists: c.advantagePersists ?? 'no crossing',
    contribution_differences_b_minus_a: c.factors.map((f) => `${f.label}: ${t(f.diffKg)}`),
    warnings: c.warnings,
    summary: c.summary,
  };
}

const explainSchema = z.object({
  explanation: z.string().min(1).max(2500),
  main_contributors: z.array(z.string().min(1).max(300)).max(6),
  break_even: z.string().min(1).max(800),
  suggestions: z.array(z.string().min(1).max(300)).max(6),
  uncertainties: z.array(z.string().min(1).max(300)).max(8),
});
export type WholeLifeExplanation = z.infer<typeof explainSchema>;

const str = { type: 'string' };
const list = { type: 'array', items: { type: 'string' } };
export const explainTool: ToolSpec<WholeLifeExplanation> = {
  name: 'explain_whole_life',
  description: 'Explain a calculated whole-life carbon comparison of two building variants to an architect.',
  inputSchema: {
    type: 'object',
    properties: {
      explanation: { ...str, description: 'Why one variant performs better initially and over time (2–5 sentences).' },
      main_contributors: { ...list, description: 'The main contributors to cumulative emissions and to the difference.' },
      break_even: { ...str, description: 'What the break-even point(s) mean, or why there is none.' },
      suggestions: { ...list, description: 'Materials or building systems worth evaluating as a further variant (no numbers).' },
      uncertainties: { ...list, description: 'Missing or uncertain inputs and how other assumptions could change the result.' },
    },
    required: ['explanation', 'main_contributors', 'break_even', 'suggestions', 'uncertainties'],
    additionalProperties: false,
  },
  schema: explainSchema,
};

const SYSTEM = `You explain a whole-life carbon comparison of two building variants that a calculation engine has already computed.
Rules:
- Use only the numbers given in the facts, written exactly as given (e.g. "12.0 t", "34%", "year 10"). Never compute, estimate or invent numbers.
- Never invent emission factors, service lives or energy consumption values. If something is missing, say it is missing.
- Module D is reported separately and is never part of the totals.
- Plain language for architects; no marketing tone.`;

export async function explainComparison(facts: ReturnType<typeof comparisonFacts>, call: typeof callTool = callTool): Promise<WholeLifeExplanation> {
  return call({ system: SYSTEM, tool: explainTool, effort: 'low', maxTokens: 3000, content: `Facts (JSON):\n${JSON.stringify(facts, null, 2)}` });
}

/** Numbers in the LLM's text that do not occur in the facts (years 1..period are allowed). */
export function unsupportedNumbers(answer: WholeLifeExplanation, facts: ReturnType<typeof comparisonFacts>): string[] {
  const factText = JSON.stringify(facts);
  const known = new Set((factText.match(/-?\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n))));
  for (let y = 0; y <= facts.study_period_years; y++) known.add(String(y));
  const text = [answer.explanation, answer.break_even, ...answer.main_contributors, ...answer.suggestions, ...answer.uncertainties].join(' ');
  const found = (text.replace(/(\d),(\d{3})/g, '$1$2').match(/-?\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n)));
  // Module and stage names (A1, B6, C4, EN 15804) are labels, not numbers.
  const labels = new Set(['1', '2', '3', '4', '5', '6', '7', '15804', '15978']);
  return [...new Set(found.filter((n) => !known.has(n) && !known.has(String(Math.abs(Number(n)))) && !labels.has(n)))];
}
