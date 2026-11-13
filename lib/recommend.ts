/**
 * Deterministic recommendations for a project: which variant is lowest-carbon, how solid that
 * conclusion is, and what to try next. No LLM; everything is derived from calculated results.
 */

export type RecVariantInput = {
  id: number;
  name: string;
  a1a3Kg: number;
  /** A–C declared; null when the plan shows A1–A3 only */
  acKg: number | null;
  perM2: number | null;
  coveragePct: number;
  linesExcluded: number;
  needsReview: number;
  /** included lines with A1–A3 kg, any order */
  lines: { materialText: string; kg: number }[];
};

export type Idea = { material: string; share: number; suggestion: string };
export type Basis = 'A-C' | 'A1-A3';

export type Recommendation = {
  basis: Basis;
  ranking: { id: number; name: string; valueKg: number; perM2: number | null; diffKg: number; coveragePct: number }[];
  best: { id: number; name: string } | null;
  headline: string;
  caveats: string[];
  /** ideas for new variants, based on the best variant's biggest materials */
  ideas: Idea[];
};

/** Material keyword (sl / en / de) → a lower-carbon direction worth testing as a variant. */
const ALTERNATIVES: { match: RegExp; suggestion: string }[] = [
  // Order matters: the first match wins (e.g. "apneno-cementni omet" is plaster, not concrete).
  { match: /omet|plaster|putz|mavč|gips|gypsum/i, suggestion: 'Try clay or lime plaster, or compare gypsum products by EPD.' },
  { match: /\bles|timber|wood|holz|clt|lepljen/i, suggestion: 'Already a low-carbon material. Check that the EPD fits, and compare manufacturers.' },
  { match: /okn|oken|window|fenster|steklo|glass|glazing|verglas/i, suggestion: 'Try timber frames, or double instead of triple glazing where energy needs allow (check the operational trade-off).' },
  { match: /beton|concrete|estrih|screed|cement/i, suggestion: 'Try concrete with less clinker (CEM III / slag cement, often 30–50 % lower), or a timber or brick structure where loads allow.' },
  { match: /armatur|rebar|jeklo|steel|stahl/i, suggestion: 'Try reinforcing steel with high recycled content (electric-arc furnace), or reduce the amount with a lighter structure.' },
  { match: /opek|opeč|brick|ziegel/i, suggestion: 'Try lighter or more porous blocks, or a timber-frame wall with the same U-value.' },
  { match: /xps|eps|polistiren|polystyrene|pur|pir|poliuretan/i, suggestion: 'Try wood-fibre, cellulose or mineral-wool insulation with the same thermal resistance.' },
  { match: /kamena volna|steklena volna|mineral|rock ?wool|glass ?wool/i, suggestion: 'Try wood-fibre or cellulose insulation, or a product with a lower EPD value from another manufacturer.' },
  { match: /alumin/i, suggestion: 'Try timber or timber-aluminium frames, or aluminium with high recycled content.' },
  { match: /bitum|membran|folij|membrane/i, suggestion: 'Compare membranes from other manufacturers; differences between EPDs are often large.' },
];

export function ideaFor(material: string): string {
  return ALTERNATIVES.find((a) => a.match.test(material))?.suggestion ?? 'Look for a product with a lower EPD value, or design with less of this material.';
}

const pct = (n: number) => `${Math.round(n)} %`;
const tonnes = (kg: number) => `${(Math.abs(kg) / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} t CO₂e`;

/** "40 % less" when both totals are positive, otherwise an absolute difference (negative totals make % meaningless). */
function less(better: number, worse: number) {
  return better > 0 && worse > 0 ? `${pct(((worse - better) / worse) * 100)} less` : `${tonnes(worse - better)} less`;
}

export function recommend(variants: RecVariantInput[]): Recommendation {
  const basis: Basis = variants.length > 0 && variants.every((v) => v.acKg !== null) ? 'A-C' : 'A1-A3';
  const value = (v: RecVariantInput) => (basis === 'A-C' ? v.acKg! : v.a1a3Kg);
  const ranked = [...variants].sort((a, b) => value(a) - value(b));
  if (!ranked.length) return { basis, ranking: [], best: null, headline: '', caveats: [], ideas: [] };
  const best = ranked[0];
  const stage = basis === 'A-C' ? 'whole-life (A–C)' : 'product-stage (A1–A3)';

  const ranking = ranked.map((v) => ({
    id: v.id,
    name: v.name,
    valueKg: value(v),
    perM2: v.perM2,
    diffKg: value(v) - value(best),
    coveragePct: v.coveragePct,
  }));

  let headline: string;
  if (ranked.length === 1) {
    headline = `${best.name} is the only finished variant. Add another design option to compare it with.`;
  } else {
    const worst = ranked[ranked.length - 1];
    const second = ranked[1];
    const gapKg = value(second) - value(best);
    const nearlyEqual = value(second) > 0 && value(best) > 0 ? gapKg / value(second) < 0.05 : gapKg < 1000;
    headline = nearlyEqual
      ? `${best.name} and ${second.name} are practically equal (${tonnes(gapKg)} apart). Decide on cost, design or other criteria.`
      : `${best.name} has the lowest ${stage} embodied carbon: ${less(value(best), value(worst))} than ${worst.name}.`;
  }

  const caveats: string[] = [];
  const negative = ranked.filter((v) => v.a1a3Kg < 0);
  if (negative.length) {
    const names = negative.map((v) => v.name).join(', ');
    caveats.push(
      basis === 'A-C'
        ? `Ranked over the whole life (A–C), not A1–A3 alone: ${names} shows negative A1–A3 because wood stores CO₂ while it grows, and that CO₂ is released again at end of life (C1–C4).`
        : `${names} shows negative A1–A3 because wood stores CO₂ while it grows. That CO₂ is released again at end of life (C1–C4), so this ranking flatters timber; compare the whole life (A–C, Studio plan) before deciding.`
    );
  }
  const low = ranked.filter((v) => v.coveragePct < 90);
  if (low.length === 1) {
    const v = low[0];
    caveats.push(`${v.name} counts only ${pct(v.coveragePct)} of its material lines (${v.linesExcluded} not counted yet), so its total is incomplete and the ranking may change.`);
  } else if (low.length > 1) {
    caveats.push(`Not all materials are counted yet (${low.map((v) => `${v.name} ${pct(v.coveragePct)}`).join(', ')}), so the totals are incomplete and the ranking may change. Review them on each variant's Materials tab.`);
  }
  for (const v of ranked) if (v.coveragePct >= 90 && v.needsReview > 0) caveats.push(`${v.name} has ${v.needsReview} match${v.needsReview === 1 ? '' : 'es'} to review.`);
  const covs = ranked.map((v) => v.coveragePct);
  if (ranked.length > 1 && Math.max(...covs) - Math.min(...covs) >= 10) caveats.push('The variants count different shares of their materials, so they are not fully comparable yet.');

  // Ideas: the best variant's three biggest emitting materials, as a share of its gross A1–A3 emissions.
  const byMaterial = new Map<string, number>();
  for (const l of best.lines) byMaterial.set(l.materialText, (byMaterial.get(l.materialText) ?? 0) + l.kg);
  const gross = [...byMaterial.values()].filter((kg) => kg > 0).reduce((a, kg) => a + kg, 0);
  const ideas = [...byMaterial.entries()]
    .filter(([, kg]) => kg > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([material, kg]) => ({ material, share: (kg / gross) * 100, suggestion: ideaFor(material) }));

  return { basis, ranking, best: { id: best.id, name: best.name }, headline, caveats, ideas };
}
