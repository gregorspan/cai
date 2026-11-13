import { z } from 'zod';
import { MAX_PLAUSIBLE_KG_CO2E_PER_KG, STAGES, type Stage } from '@/lib/calc/engine';
import { normalizeUnit } from '@/lib/calc/units';
import type { EpdStandard } from '@/lib/db/schema';
import { currentQualityFlags, todayIso } from '@/lib/epd/quality';

/**
 * Turns a Quarry `get_product` answer into one `epds` row + `epd_stage_values` rows.
 * Built from the real responses in data/fixtures/quarry (see docs/QUARRY_TOOLS.md).
 * Never invents values: a stage that is not printed stays undeclared.
 */

const label = z.object({ sl: z.string().optional(), en: z.string().optional() }).partial();

const climateRow = z.object({
  key: z.string(),
  name: z.string().optional(),
  unit: z.string().optional(),
  values: z.record(z.string(), z.number().nullable()).default({}),
  disagrees: z.array(z.string()).default([]),
  parse_errors: z.array(z.unknown()).default([]),
});

const climateBlock = z.object({
  applies_to: z.string().optional(),
  origin: z.string().optional(),
  rows: z.array(climateRow).default([]),
});

const quarryDocument = z.object({
  id: z.number(),
  type: z.object({ id: z.string() }).partial().optional(),
  code: z.string().nullish(),
  title: z.string().nullish(),
  owner_text: z.string().nullish(),
  valid_from: z.string().nullish(),
  valid_until: z.string().nullish(),
  validity: z.string().nullish(),
  presence: z.string().nullish(),
  declared_unit: z
    .object({
      amount: z.number().nullish(),
      unit: z.string().nullish(),
      unit_text: z.string().nullish(),
      raw_amount: z.string().nullish(),
      parse_error: z.boolean().nullish(),
    })
    .nullish(),
});

export const quarryProductSchema = z
  .object({
    id: z.number(),
    name: z.string(),
    code: z.string().nullish(),
    company: z.object({ id: z.number().optional(), name: z.string(), country: z.string().nullish() }).nullish(),
    categories: z.array(z.object({ id: z.string(), label: label.optional() })).default([]),
    description: label.nullish(),
    has_valid_epd: z.boolean().nullish(),
    sources: z
      .array(z.object({ source_id: z.string().optional(), url: z.string().optional() }).passthrough())
      .default([]),
    properties: z
      .array(
        z
          .object({
            key: z.string(),
            unit: z.string().nullish(),
            min: z.number().nullish(),
            max: z.number().nullish(),
            raw_value: z.string().nullish(),
            raw_unit: z.string().nullish(),
            document_id: z.number().nullish(),
          })
          .passthrough()
      )
      .default([]),
    documents: z
      .array(
        z.object({
          document: quarryDocument,
          link_kind: z.string().nullish(),
          link_status: z.string().nullish(),
          climate: z.array(climateBlock).default([]),
          /** present when get_product is called with `indicator` (GWP-fossil/-biogenic/-luluc) */
          indicators: z.array(climateBlock).default([]),
        })
      )
      .default([]),
  })
  .passthrough();
export type QuarryProduct = z.infer<typeof quarryProductSchema>;

export const quarrySearchItemSchema = z
  .object({
    id: z.number(),
    name: z.string(),
    code: z.string().nullish(),
    company: z.object({ name: z.string(), country: z.string().nullish() }).partial().nullish(),
    categories: z.array(z.object({ id: z.string(), label: label.optional() })).default([]),
    description: label.nullish(),
    has_valid_epd: z.boolean().nullish(),
    score: z.number().nullish(),
  })
  .passthrough();
export const quarrySearchSchema = z.object({
  items: z.array(quarrySearchItemSchema).default([]),
  next_cursor: z.string().nullish(),
  no_strong_match: z.boolean().nullish(),
});
export type QuarrySearchItem = z.infer<typeof quarrySearchItemSchema>;
export type QuarrySearch = z.infer<typeof quarrySearchSchema>;

/** GWP-total split per stage (EN 15804+A2). A null part means "not declared". */
export type GwpSplit = { fossil: number | null; biogenic: number | null; luluc: number | null };

export type NormalizedEpd = {
  epd: {
    source: 'quarry';
    externalId: string;
    productName: string;
    manufacturer: string | null;
    manufacturerCountry: string | null;
    category: string | null;
    declaredUnit: string;
    declaredUnitAmount: number;
    densityKgM3: number | null;
    validUntil: string | null;
    sourceUrl: string | null;
    pdfPage: null;
    documentCode: string | null;
    scheme: string | null;
    standard: EpdStandard | null;
    referenceYear: number | null;
    publicationDate: string | null;
    qualityFlags: string[];
    rawJson: unknown;
  };
  stages: Partial<Record<Stage, number>>;
  /** Only stages with at least one declared split part are present. */
  split: Partial<Record<Stage, GwpSplit>>;
  notes: string[];
};

/** Quarry `sources[].source_id` → the programme operator that registers the EPD. */
export const QUARRY_SOURCE_OPERATORS: Record<string, string> = {
  zag: 'ZAG',
  kiwa: 'Kiwa',
  epd_italy: 'EPD Italy',
  ibu: 'IBU',
  epd_norge: 'EPD Norge',
  itb: 'ITB',
  environdec: 'The International EPD System',
  epd_international: 'The International EPD System',
  oekobaudat: 'ÖKOBAUDAT',
  bau_epd: 'Bau EPD',
  inies: 'INIES',
  epd_danmark: 'EPD Danmark',
  rts: 'RTS EPD',
  smart_epd: 'Smart EPD',
};

const LINK_KIND_SCORE: Record<string, number> = {
  exact: 4,
  average: 3,
  reference_product: 2,
  component: 1,
  page_listed: 1,
  unclear: 0,
};

const DENSITY_MIN = 5; // kg/m3 — below this no building material is plausible
const DENSITY_MAX = 25000;

function canonicalModule(key: string): { base: string; scenario: string | null } {
  const [modRaw, scenario] = key.split(':');
  const mod = modRaw
    .toUpperCase()
    .replace(/[–—]/g, '-')
    .replace(/\s/g, '')
    .replace(/^A1-3$/, 'A1-A3');
  return { base: mod, scenario: scenario ?? null };
}

function gwpRow(block: z.infer<typeof climateBlock>) {
  return block.rows.find((r) => r.key.toLowerCase() === 'gwp-total');
}

/** Extracts per-stage GWP-total values from one climate row. */
export function extractStages(values: Record<string, number | null>): {
  stages: Partial<Record<Stage, number>>;
  /** Source keys behind each stage value (one key, or A1+A2+A3), so other indicators can follow the same choice. */
  keys: Partial<Record<Stage, string[]>>;
  notes: string[];
  flags: string[];
} {
  const keyOf = new Map<string, string>();
  const direct = new Map<string, number>();
  const scenarios = new Map<string, { scenario: string; value: number }[]>();
  for (const [k, v] of Object.entries(values)) {
    if (v === null || v === undefined || !Number.isFinite(v)) continue;
    const { base, scenario } = canonicalModule(k);
    keyOf.set(scenario ? `${base}:${scenario}` : base, k);
    if (scenario) {
      scenarios.set(base, [...(scenarios.get(base) ?? []), { scenario, value: v }]);
    } else {
      direct.set(base, v);
    }
  }
  const stages: Partial<Record<Stage, number>> = {};
  const keys: Partial<Record<Stage, string[]>> = {};
  const notes: string[] = [];
  const flags: string[] = [];

  for (const stage of STAGES) {
    if (direct.has(stage)) {
      stages[stage] = direct.get(stage)!;
      keys[stage] = [keyOf.get(stage)!];
      continue;
    }
    const sc = scenarios.get(stage);
    if (sc && sc.length) {
      // Deterministic, conservative choice: the highest value (least credit / most emissions).
      const chosen = [...sc].sort((a, b) => b.value - a.value || a.scenario.localeCompare(b.scenario))[0];
      stages[stage] = chosen.value;
      keys[stage] = [keyOf.get(`${stage}:${chosen.scenario}`)!];
      notes.push(
        `${stage}: scenario "${chosen.scenario}" used (highest of ${sc.map((s) => s.scenario).join(', ')})`
      );
      if (!flags.includes('scenario_choice')) flags.push('scenario_choice');
    }
  }
  if (stages['A1-A3'] === undefined && direct.has('A1') && direct.has('A2') && direct.has('A3')) {
    stages['A1-A3'] = direct.get('A1')! + direct.get('A2')! + direct.get('A3')!;
    keys['A1-A3'] = ['A1', 'A2', 'A3'].map((m) => keyOf.get(m)!);
    notes.push('A1-A3 = A1 + A2 + A3 (printed separately)');
    flags.push('a1a3_summed');
  }
  return { stages, keys, notes, flags };
}

/**
 * Reads the GWP split for the stages GWP-total was taken from, using exactly the same source
 * keys (same scenario, same A1+A2+A3 sum). A part is null when any of its keys is missing.
 */
export function extractSplit(
  keys: Partial<Record<Stage, string[]>>,
  parts: { fossil?: Record<string, number | null> | null; biogenic?: Record<string, number | null> | null; luluc?: Record<string, number | null> | null }
): Partial<Record<Stage, GwpSplit>> {
  const read = (vals: Record<string, number | null> | null | undefined, ks: string[]): number | null => {
    if (!vals) return null;
    let sum = 0;
    for (const k of ks) {
      const v = vals[k];
      if (v === null || v === undefined || !Number.isFinite(v)) return null;
      sum += v;
    }
    return sum;
  };
  const out: Partial<Record<Stage, GwpSplit>> = {};
  for (const [stage, ks] of Object.entries(keys) as [Stage, string[]][]) {
    const s = { fossil: read(parts.fossil, ks), biogenic: read(parts.biogenic, ks), luluc: read(parts.luluc, ks) };
    if (s.fossil !== null || s.biogenic !== null || s.luluc !== null) out[stage] = s;
  }
  return out;
}

/** Split parts may differ from GWP-total by rounding; beyond this share they are flagged. */
export const SPLIT_SUM_TOLERANCE = 0.05;

/**
 * Checks the split against GWP-total for A1-A3: the parts must add up to the total (within 5 %
 * or 0.01) and GWP-luluc must not outweigh GWP-fossil (a sign that columns were swapped in the
 * source). Returns `gwp_split_inconsistent` plus a note; values are never changed.
 */
export function splitConsistency(
  stages: Partial<Record<Stage, number>>,
  split: Partial<Record<Stage, GwpSplit>>
): { flags: string[]; notes: string[] } {
  const total = stages['A1-A3'];
  const s = split['A1-A3'];
  if (total === undefined || !s || s.fossil === null || s.biogenic === null || s.luluc === null) return { flags: [], notes: [] };
  const sum = s.fossil + s.biogenic + s.luluc;
  const notes: string[] = [];
  if (Math.abs(sum - total) > Math.max(0.01, SPLIT_SUM_TOLERANCE * Math.abs(total))) {
    notes.push(`A1-A3: GWP-fossil + biogenic + luluc = ${sum} differs from GWP-total ${total}`);
  }
  if (Math.abs(s.luluc) > Math.abs(s.fossil)) {
    notes.push(`A1-A3: GWP-luluc ${s.luluc} is larger than GWP-fossil ${s.fossil}; the split columns are probably swapped in the source`);
  }
  return notes.length ? { flags: ['gwp_split_inconsistent'], notes } : { flags: [], notes: [] };
}

/** Uppercase ISO alpha-2 code, or null for anything else (e.g. "RER", "GLO", empty). */
export function countryCode(v: string | null | undefined): string | null {
  const c = (v ?? '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? c : null;
}

/** Normalizes a standard name ("EN 15804+A2 (EF 3.1)", "EN15804 + A1") to an EpdStandard. */
export function parseStandard(text: string | null | undefined): EpdStandard | null {
  const m = /EN\s*15804\s*\+\s*A\s*([12])/i.exec(text ?? '');
  return m ? (`EN 15804+A${m[1]}` as EpdStandard) : null;
}

type DocLink = QuarryProduct['documents'][number];

function rankDocument(d: DocLink): number {
  if (d.link_status === 'mismatch') return -1;
  const block = d.climate.find((c) => gwpRow(c));
  if (!block) return -1;
  const row = gwpRow(block)!;
  const { stages } = extractStages(row.values);
  let score = (LINK_KIND_SCORE[d.link_kind ?? 'unclear'] ?? 0) * 10;
  if (d.document.validity === 'valid') score += 20;
  else if (d.document.validity !== 'expired') score += 10;
  if (d.document.presence === 'active') score += 5;
  if (stages['A1-A3'] !== undefined) score += 40;
  if ((d.document.type?.id ?? 'epd') === 'epd') score += 3;
  return score;
}

/** Picks the best linked EPD document of a product (deterministic). */
export function pickDocument(product: QuarryProduct): DocLink | null {
  const ranked = product.documents
    .map((d) => ({ d, score: rankDocument(d) }))
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score || a.d.document.id - b.d.document.id);
  return ranked[0]?.d ?? null;
}

function pickClimateBlock(product: QuarryProduct, d: DocLink) {
  const withGwp = d.climate.filter((c) => gwpRow(c));
  const score = (c: z.infer<typeof climateBlock>) =>
    (c.applies_to === product.name ? 2 : 0) + (c.origin === 'document' ? 1 : 0);
  return [...withGwp].sort((a, b) => score(b) - score(a))[0] ?? null;
}

export function pickDensity(product: QuarryProduct): { value: number | null; flag: string | null; note: string | null } {
  const p = product.properties.find((x) => x.key === 'density');
  if (!p) return { value: null, flag: null, note: null };
  const unit = (p.unit ?? '').replace('³', '3').toLowerCase();
  const v = p.min !== null && p.min !== undefined && p.max !== null && p.max !== undefined ? (p.min + p.max) / 2 : p.min ?? p.max ?? null;
  if (v === null || unit !== 'kg/m3') {
    return { value: null, flag: 'density_unusable', note: `density property not usable (${p.raw_value ?? '?'} ${p.raw_unit ?? p.unit ?? ''})` };
  }
  if (v < DENSITY_MIN || v > DENSITY_MAX) {
    return {
      value: null,
      flag: 'density_implausible',
      note: `density ${p.raw_value ?? v} ${p.raw_unit ?? 'kg/m3'} is implausible and was ignored`,
    };
  }
  return { value: v, flag: null, note: null };
}

/** Returns null when the product has no linked document with GWP-total values. */
export function normalizeQuarryProduct(input: unknown): NormalizedEpd | null {
  const product = quarryProductSchema.parse(input);
  const link = pickDocument(product);
  if (!link) return null;
  const block = pickClimateBlock(product, link);
  if (!block) return null;
  const row = gwpRow(block)!;
  const { stages, keys, notes, flags } = extractStages(row.values);
  if (Object.keys(stages).length === 0) return null;

  // GWP split: the indicators block for the same table (same applies_to and origin).
  const indBlock =
    link.indicators.find((b) => b.applies_to === block.applies_to && b.origin === block.origin) ??
    link.indicators.find((b) => b.origin === block.origin) ??
    null;
  const indRow = (key: string) => indBlock?.rows.find((r) => r.key.toLowerCase() === key)?.values ?? null;
  const split = extractSplit(keys, { fossil: indRow('gwp-fossil'), biogenic: indRow('gwp-biogenic'), luluc: indRow('gwp-luluc') });
  const hasSplit = Object.keys(split).length > 0;
  // Only +A2 EPDs declare GWP-fossil/-biogenic/-luluc; Quarry does not state the standard otherwise.
  const standard: EpdStandard | null = hasSplit ? 'EN 15804+A2' : null;
  if (!hasSplit) flags.push('no_gwp_split');
  const consistency = splitConsistency(stages, split);
  flags.push(...consistency.flags);
  notes.push(...consistency.notes);

  const sourceId = product.sources.find((s) => s.source_id)?.source_id ?? null;
  const scheme = sourceId ? QUARRY_SOURCE_OPERATORS[sourceId] ?? sourceId : null;

  const doc = link.document;
  const du = doc.declared_unit;
  const declaredUnit = normalizeUnit(du?.unit) ?? normalizeUnit(du?.unit_text) ?? (du?.unit_text || du?.unit || 'unknown');
  const declaredUnitAmount = du?.amount && du.amount > 0 ? du.amount : 1;
  if (!du?.amount) notes.push('declared unit amount missing, assumed 1');
  if (du?.parse_error) flags.push('declared_unit_parse_error');
  if (!normalizeUnit(declaredUnit)) flags.push('declared_unit_unsupported');

  const density = pickDensity(product);
  if (density.flag) flags.push(density.flag);
  if (density.note) notes.push(density.note);

  if (doc.validity === 'expired') flags.push('expired');
  if (doc.validity === 'unknown' || !doc.valid_until) flags.push('validity_unknown');
  if (row.disagrees.length) {
    flags.push('registry_document_disagree');
    notes.push(`registry and document values differ for: ${row.disagrees.join(', ')}`);
  }
  if (block.origin === 'registry') flags.push('registry_values_only');
  if (link.link_kind && link.link_kind !== 'exact') flags.push(`link_${link.link_kind}`);
  if (link.link_status && link.link_status !== 'confirmed') flags.push('link_unconfirmed');
  if (row.parse_errors.length) flags.push('parse_errors');
  if (stages['A1-A3'] === undefined) flags.push('no_a1a3');
  const massPerDu = declaredUnit === 'kg' ? declaredUnitAmount : declaredUnit === 't' ? declaredUnitAmount * 1000 : null;
  if (massPerDu && stages['A1-A3'] !== undefined && Math.abs(stages['A1-A3'] / massPerDu) > MAX_PLAUSIBLE_KG_CO2E_PER_KG) {
    flags.push('gwp_implausible');
    notes.push(`A1-A3 ${stages['A1-A3']} per ${declaredUnitAmount} ${declaredUnit} is above ${MAX_PLAUSIBLE_KG_CO2E_PER_KG} kg CO2e/kg; the declared unit is probably wrong in the source`);
  }

  const cat = product.categories[0];
  return {
    epd: {
      source: 'quarry',
      externalId: `${product.id}:${doc.id}`,
      productName: product.name,
      manufacturer: product.company?.name ?? doc.owner_text ?? null,
      manufacturerCountry: countryCode(product.company?.country),
      category: cat ? cat.label?.en ?? cat.id : null,
      declaredUnit,
      declaredUnitAmount,
      densityKgM3: density.value,
      validUntil: doc.valid_until ?? null,
      sourceUrl: product.sources.find((s) => s.url)?.url ?? null,
      pdfPage: null,
      documentCode: doc.code ?? null,
      scheme,
      standard,
      referenceYear: null,
      // Quarry gives the EPD's issue date as valid_from
      publicationDate: doc.valid_from ?? null,
      qualityFlags: [...new Set(flags)].sort(),
      rawJson: {
        quarry_product_id: product.id,
        quarry_document_id: doc.id,
        document: doc,
        link_kind: link.link_kind,
        link_status: link.link_status,
        climate_origin: block.origin,
        climate_applies_to: block.applies_to,
        gwp_unit: row.unit,
        gwp_values: row.values,
        gwp_split_values: indBlock ? Object.fromEntries(indBlock.rows.map((r) => [r.key, r.values])) : null,
        quarry_source_id: sourceId,
        notes,
        product,
      },
    },
    stages,
    split,
    notes,
  };
}

/** Compact candidate summary for the matching prompt. */
export function summarizeCandidate(input: unknown) {
  const product = quarryProductSchema.parse(input);
  const n = normalizeQuarryProduct(product);
  return {
    id: product.id,
    name: product.name,
    manufacturer: product.company?.name ?? null,
    country: product.company?.country ?? null,
    category: product.categories.map((c) => c.label?.en ?? c.id).join(', ') || null,
    description: product.description?.en?.slice(0, 240) ?? null,
    declared_unit: n ? `${n.epd.declaredUnitAmount} ${n.epd.declaredUnit}` : null,
    density_kg_m3: n?.epd.densityKgM3 ?? null,
    stages: n ? Object.keys(n.stages) : [],
    a1a3_gwp: n?.stages['A1-A3'] ?? null,
    valid_until: n?.epd.validUntil ?? null,
    scheme: n?.epd.scheme ?? null,
    standard: n?.epd.standard ?? null,
    quality_flags: n ? currentQualityFlags(n.epd.qualityFlags, n.epd.validUntil, todayIso()) : ['no_gwp_data'],
  };
}
