/**
 * Mat 02: EPD product coverage inventory (production, readiness only) and the optional
 * "Mat 02 — V7.0 Research Calculator (unverified)" (research mode only).
 *
 * Pure. The inventory joins each counted bill-of-quantities line (and confirmed layer) to its EPD.
 * In this app one EPD represents one product, so products are keyed by EPD; several lines using
 * the same EPD are one product and are never counted twice.
 */
import type { LineResult, VariantResult } from '@/lib/calc/engine';
import { prov } from './catalog';
import type { EpdKind, RuleProvenance } from './types';

/** EPD metadata the engine result does not carry (loaded from the EPD table). */
export type EpdMeta = {
  id: number;
  scheme: string | null;
  standard: string | null;
  publicationDate: string | null;
  category: string | null;
  source: string;
};

/** Team classification of one EPD (Mat 02 issue data, keyed by EPD id). */
export type EpdClassification = {
  kind?: EpdKind | null;
  /** Material category the team assigns (dominant material by volume for composite products) */
  category?: string | null;
  /** The team reviewed kind and category against the declaration */
  reviewed?: boolean;
  /** Post-construction: purchase/installation confirmed */
  installed?: boolean;
  note?: string;
};

export type Validity = 'valid' | 'expired' | 'unknown';

export type ProductRow = {
  key: string;
  epdId: number | null;
  productName: string;
  manufacturer: string | null;
  documentCode: string | null;
  programmeOperator: string | null;
  standard: string | null;
  validUntil: string | null;
  publicationDate: string | null;
  sourceUrl: string | null;
  lines: { lineItemId: number; description: string; materialText: string; elementType: string | null }[];
  kind: EpdKind | null;
  category: string | null;
  /** App EPD category, offered as a starting point; not a BREEAM category */
  suggestedCategory: string | null;
  reviewed: boolean;
  installed: boolean;
  validityAtSpecification: Validity;
  validityToday: Validity;
  problems: string[];
};

export type Mat02Inventory = {
  products: ProductRow[];
  /** Counted lines without an EPD (cannot contribute) */
  withoutEpd: { lineItemId: number; description: string; materialText: string }[];
  duplicates: { documentCode: string; epdIds: number[] }[];
  specificationDate: string | null;
};

export function validityOn(validUntil: string | null | undefined, date: string | null): Validity {
  if (!validUntil || !date) return 'unknown';
  if (!/^\d{4}-\d{2}-\d{2}/.test(validUntil)) return 'unknown';
  return validUntil.slice(0, 10) >= date ? 'valid' : 'expired';
}

function counted(result: VariantResult): { line: LineResult; parts: LineResult[] }[] {
  return result.lines
    .filter((l) => l.included)
    .map((l) => ({ line: l, parts: l.layers?.length ? (l.layers.filter((x) => x.included) as LineResult[]) : [l] }));
}

export function buildInventory(
  result: VariantResult | null,
  meta: Map<number, EpdMeta>,
  classes: Record<string, EpdClassification>,
  specificationDate: string | null,
  today: string
): Mat02Inventory {
  const products = new Map<string, ProductRow>();
  const withoutEpd: Mat02Inventory['withoutEpd'] = [];
  for (const { line, parts } of result ? counted(result) : []) {
    for (const p of parts) {
      const e = p.epd;
      if (!e) {
        withoutEpd.push({ lineItemId: line.lineItemId, description: line.description, materialText: p.materialText });
        continue;
      }
      const key = e.id != null ? `epd:${e.id}` : `ext:${e.source}:${e.externalId}`;
      const m = e.id != null ? meta.get(e.id) : undefined;
      const c = (e.id != null ? classes[String(e.id)] : undefined) ?? {};
      let row = products.get(key);
      if (!row) {
        row = {
          key,
          epdId: e.id ?? null,
          productName: e.productName,
          manufacturer: e.manufacturer ?? null,
          documentCode: e.documentCode ?? null,
          programmeOperator: m?.scheme ?? null,
          standard: m?.standard ?? null,
          validUntil: e.validUntil ?? null,
          publicationDate: m?.publicationDate ?? null,
          sourceUrl: e.sourceUrl ?? null,
          lines: [],
          kind: c.kind ?? null,
          category: c.category?.trim() || null,
          suggestedCategory: m?.category ?? null,
          reviewed: !!c.reviewed,
          installed: !!c.installed,
          validityAtSpecification: validityOn(e.validUntil, specificationDate),
          validityToday: validityOn(e.validUntil, today),
          problems: [],
        };
        products.set(key, row);
      }
      if (!row.lines.some((x) => x.lineItemId === line.lineItemId))
        row.lines.push({ lineItemId: line.lineItemId, description: line.description, materialText: p.materialText, elementType: line.elementType });
    }
  }
  const rows = [...products.values()];
  const byCode = new Map<string, number[]>();
  for (const r of rows) if (r.documentCode && r.epdId != null) byCode.set(r.documentCode.trim().toLowerCase(), [...(byCode.get(r.documentCode.trim().toLowerCase()) ?? []), r.epdId]);
  const duplicates = [...byCode.entries()].filter(([, ids]) => ids.length > 1).map(([documentCode, epdIds]) => ({ documentCode, epdIds }));
  const dupIds = new Set(duplicates.flatMap((d) => d.epdIds));
  for (const r of rows) {
    if (!r.documentCode) r.problems.push('No EPD registration number');
    if (!r.programmeOperator) r.problems.push('Programme operator / verification not recorded');
    if (!specificationDate) r.problems.push('Specification date not set: validity at specification unknown');
    else if (r.validityAtSpecification === 'expired') r.problems.push('Expired at the specification date');
    else if (r.validityAtSpecification === 'unknown') r.problems.push('Validity date missing');
    if (!r.kind) r.problems.push('EPD kind not classified');
    if (!r.category) r.problems.push('Material category not assigned');
    if (r.epdId != null && dupIds.has(r.epdId)) r.problems.push('Same EPD number appears on another record (possible duplicate)');
  }
  return { products: rows, withoutEpd, duplicates, specificationDate };
}

// ---------------------------------------------------------------------------
// Research calculator (historical v7.0, unverified): OFF unless research mode is on
// ---------------------------------------------------------------------------

export const MAT02_RESEARCH_RULESET = {
  id: 'mat02-v7.0-research/2025-07-16',
  label: 'Mat 02 — V7.0 Research Calculator (unverified)',
  weights: {
    generic: { value: 0.5, provenance: prov('Mat 02', 'S4', '286–288') },
    manufacturer_average: { value: 0.75, provenance: prov('Mat 02', 'S4', '286–288') },
    product_specific: { value: 1.5, provenance: prov('Mat 02', 'S4', '286–288') },
  } satisfies Record<EpdKind, { value: number; provenance: RuleProvenance }>,
  categoryCap: { value: 4, provenance: prov('Mat 02', 'S4', '286–288') },
  threshold: { value: 20, provenance: prov('Mat 02', 'S4', '286–288') },
  notes: [
    'Weights, cap and threshold are read from a third-party-hosted 2025 v7.0.0 text (THIRD_PARTY_UNVERIFIED). The mapping of 0.5 / 0.75 / 1.5 to generic / manufacturer-average / product-specific follows the order given in the specification and must be confirmed.',
    'Values are indicative reference EPD points (historical v7) — never BREEAM credits, and never used in a total or rating.',
    'Eligibility needs: EPD kind and category reviewed by the team, valid at the specification date, programme operator recorded, not a duplicate.',
  ],
} as const;

export type ResearchResult = {
  label: string;
  rulesetId: string;
  perProduct: { key: string; productName: string; category: string | null; kind: EpdKind | null; eligible: boolean; reasons: string[]; points: number }[];
  perCategory: { category: string; raw: number; capped: number }[];
  indicativeReferencePoints: number;
  threshold: number;
  thresholdReached: boolean;
  caveat: string;
};

export function mat02Research(inv: Mat02Inventory): ResearchResult {
  const R = MAT02_RESEARCH_RULESET;
  const perProduct = inv.products.map((p) => {
    const reasons: string[] = [];
    if (!p.kind) reasons.push('EPD kind not classified');
    if (!p.category) reasons.push('category not assigned');
    if (!p.reviewed) reasons.push('classification not reviewed');
    if (p.validityAtSpecification !== 'valid') reasons.push(p.validityAtSpecification === 'expired' ? 'expired at specification' : 'validity at specification unknown');
    if (!p.programmeOperator) reasons.push('programme operator not recorded');
    if (p.problems.some((x) => x.startsWith('Same EPD number'))) reasons.push('possible duplicate');
    const eligible = reasons.length === 0;
    return { key: p.key, productName: p.productName, category: p.category, kind: p.kind, eligible, reasons, points: eligible && p.kind ? R.weights[p.kind].value : 0 };
  });
  const byCat = new Map<string, number>();
  for (const x of perProduct) if (x.eligible && x.category) byCat.set(x.category.toLowerCase(), (byCat.get(x.category.toLowerCase()) ?? 0) + x.points);
  const perCategory = [...byCat.entries()].map(([category, raw]) => ({ category, raw, capped: Math.min(raw, R.categoryCap.value) })).sort((a, b) => b.capped - a.capped);
  const total = perCategory.reduce((s, c) => s + c.capped, 0);
  return {
    label: R.label,
    rulesetId: R.id,
    perProduct,
    perCategory,
    indicativeReferencePoints: total,
    threshold: R.threshold.value,
    thresholdReached: total >= R.threshold.value,
    caveat: 'Indicative reference EPD points (historical v7). Not BREEAM credits, not verified for v7.1, excluded from every total and rating.',
  };
}
