import { z } from 'zod';
import { MAX_PLAUSIBLE_KG_CO2E_PER_KG, STAGES, type Stage } from '@/lib/calc/engine';
import { normalizeUnit } from '@/lib/calc/units';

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

const quarryCompanyRef = z.object({ id: z.number().optional(), name: z.string(), country: z.string().nullish() });

const quarryDocument = z.object({
  id: z.number(),
  company: quarryCompanyRef.nullish(),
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
    company: quarryCompanyRef.nullish(),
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
    company: z.object({ id: z.number(), name: z.string(), country: z.string().nullish() }).partial().nullish(),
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
/** `get_company` / `search_companies` item (data/fixtures/quarry/get_company_*.json). */
export const quarryCompanySchema = z
  .object({
    id: z.number(),
    name: z.string(),
    country: z.string().nullish(),
    domain: z.string().nullish(),
    product_count: z.number().nullish(),
    document_count: z.number().nullish(),
  })
  .passthrough();
export type QuarryCompany = z.infer<typeof quarryCompanySchema>;
export const quarryCompanySearchSchema = z.object({
  items: z.array(quarryCompanySchema).default([]),
  next_cursor: z.string().nullish(),
});

/**
 * Normalizes a country to an uppercase ISO 3166 alpha-2 code. Quarry already sends codes ("SI");
 * anything else (names, blanks, regions such as "EU", "RER", "GLO") is treated as unknown instead of guessed.
 */
const NOT_A_COUNTRY = new Set(['EU', 'UN', 'XX', 'ZZ']);
export function normalizeCountry(raw: string | null | undefined): string | null {
  const c = (raw ?? '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(c) && !NOT_A_COUNTRY.has(c) ? c : null;
}

/** Manufacturer country: the product's company, else the EPD document's company. */
export function manufacturerCountry(
  product: Pick<QuarryProduct, 'company'>,
  doc?: { company?: { country?: string | null } | null } | null
): string | null {
  return normalizeCountry(product.company?.country) ?? normalizeCountry(doc?.company?.country);
}

/** Country from a `get_company` answer. */
export function companyCountry(input: unknown): string | null {
  const parsed = quarryCompanySchema.safeParse(input);
  return parsed.success ? normalizeCountry(parsed.data.country) : null;
}

export type QuarrySearchItem = z.infer<typeof quarrySearchItemSchema>;
export type QuarrySearch = z.infer<typeof quarrySearchSchema>;

export type NormalizedEpd = {
  epd: {
    source: 'quarry';
    externalId: string;
    productName: string;
    manufacturer: string | null;
    /** uppercase ISO alpha-2, null when unknown */
    manufacturerCountry: string | null;
    category: string | null;
    declaredUnit: string;
    declaredUnitAmount: number;
    densityKgM3: number | null;
    validUntil: string | null;
    sourceUrl: string | null;
    pdfPage: null;
    documentCode: string | null;
    qualityFlags: string[];
    rawJson: unknown;
  };
  stages: Partial<Record<Stage, number>>;
  notes: string[];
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
  notes: string[];
  flags: string[];
} {
  const direct = new Map<string, number>();
  const scenarios = new Map<string, { scenario: string; value: number }[]>();
  for (const [k, v] of Object.entries(values)) {
    if (v === null || v === undefined || !Number.isFinite(v)) continue;
    const { base, scenario } = canonicalModule(k);
    if (scenario) {
      scenarios.set(base, [...(scenarios.get(base) ?? []), { scenario, value: v }]);
    } else {
      direct.set(base, v);
    }
  }
  const stages: Partial<Record<Stage, number>> = {};
  const notes: string[] = [];
  const flags: string[] = [];

  for (const stage of STAGES) {
    if (direct.has(stage)) {
      stages[stage] = direct.get(stage)!;
      continue;
    }
    const sc = scenarios.get(stage);
    if (sc && sc.length) {
      // Deterministic, conservative choice: the highest value (least credit / most emissions).
      const chosen = [...sc].sort((a, b) => b.value - a.value || a.scenario.localeCompare(b.scenario))[0];
      stages[stage] = chosen.value;
      notes.push(
        `${stage}: scenario "${chosen.scenario}" used (highest of ${sc.map((s) => s.scenario).join(', ')})`
      );
      if (!flags.includes('scenario_choice')) flags.push('scenario_choice');
    }
  }
  if (stages['A1-A3'] === undefined && direct.has('A1') && direct.has('A2') && direct.has('A3')) {
    stages['A1-A3'] = direct.get('A1')! + direct.get('A2')! + direct.get('A3')!;
    notes.push('A1-A3 = A1 + A2 + A3 (printed separately)');
    flags.push('a1a3_summed');
  }
  return { stages, notes, flags };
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
  const { stages, notes, flags } = extractStages(row.values);
  if (Object.keys(stages).length === 0) return null;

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
      manufacturer: product.company?.name ?? doc.company?.name ?? doc.owner_text ?? null,
      manufacturerCountry: manufacturerCountry(product, doc),
      category: cat ? cat.label?.en ?? cat.id : null,
      declaredUnit,
      declaredUnitAmount,
      densityKgM3: density.value,
      validUntil: doc.valid_until ?? null,
      sourceUrl: product.sources.find((s) => s.url)?.url ?? null,
      pdfPage: null,
      documentCode: doc.code ?? null,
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
        notes,
        product,
      },
    },
    stages,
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
    country: n?.epd.manufacturerCountry ?? normalizeCountry(product.company?.country),
    category: product.categories.map((c) => c.label?.en ?? c.id).join(', ') || null,
    description: product.description?.en?.slice(0, 240) ?? null,
    declared_unit: n ? `${n.epd.declaredUnitAmount} ${n.epd.declaredUnit}` : null,
    density_kg_m3: n?.epd.densityKgM3 ?? null,
    stages: n ? Object.keys(n.stages) : [],
    a1a3_gwp: n?.stages['A1-A3'] ?? null,
    valid_until: n?.epd.validUntil ?? null,
    quality_flags: n?.epd.qualityFlags ?? ['no_gwp_data'],
  };
}
