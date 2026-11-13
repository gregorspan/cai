import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { layers, lineItems, matchCache, matches, type Layer, type LineItem, type MatchStatus } from '@/lib/db/schema';
import { callTool, type ToolSpec } from '@/lib/ai/llm';
import { getProduct, QuarryUnavailableError, searchProducts } from '@/lib/quarry/client';
import { normalizeQuarryProduct, summarizeCandidate } from '@/lib/quarry/normalize';
import { cacheCandidateSummary, searchCachedEpds, upsertNormalizedEpd } from '@/lib/epd/store';
import { fetchSoda4lcaEpd, searchProcesses, Soda4lcaUnavailableError, soda4lcaConfigured } from '@/lib/epd/soda4lca';
import { summarizeSoda4lcaCandidate } from '@/lib/epd/soda4lca-normalize';
import { normalizeText } from '@/lib/text/similarity';
import { resolveVersionId } from '@/lib/variants/calc';

/**
 * EPD matching. The LLM only proposes search queries and picks among real candidates;
 * every number comes from Quarry, soda4LCA or the EPD cache, and all arithmetic is in lib/calc.
 * Source order: Quarry → soda4LCA (if SODA4LCA_BASE_URL is set) → local EPD cache.
 */

export const MAX_CANDIDATES = 15;

export function normalizeMaterialText(s: string): string {
  return normalizeText(s);
}

export function statusForConfidence(confidence: number, hasEpd: boolean): MatchStatus {
  if (!hasEpd) return 'no_match';
  if (confidence >= 0.7) return 'auto';
  if (confidence >= 0.4) return 'needs_review';
  return 'no_match';
}

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

const makeQueriesTool: ToolSpec<{ queries: string[] }> = {
  name: 'make_queries',
  description:
    'Return 1-3 short search queries for a construction-product database (Quarry, or a soda4LCA node such as ÖKOBAUDAT) that aggregates EPDs from ÖKOBAUDAT (German), Kiwa, EPD Italy, AENOR, ITB, EPD Ireland, RTS and ZAG (Slovenia).',
  inputSchema: {
    type: 'object',
    properties: {
      queries: {
        type: 'array',
        items: { type: 'string' },
        description: '1-3 queries. Mix German and English product terms (e.g. "Transportbeton C25/30", "ready-mixed concrete C25/30").',
      },
    },
    required: ['queries'],
    additionalProperties: false,
  },
  schema: z.object({ queries: z.array(z.string().min(2).max(120)).min(1).max(3) }),
};

const chooseEpdSchema = z.object({
  epd_external_id: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  reasoning: z.string().max(600),
  needs_density: z.boolean(),
  needs_thickness: z.boolean(),
});
export type ChooseEpd = z.infer<typeof chooseEpdSchema>;

const chooseEpdTool: ToolSpec<ChooseEpd> = {
  name: 'choose_epd',
  description: 'Choose the candidate EPD that best represents the material of the line item, or null if none fits.',
  inputSchema: {
    type: 'object',
    properties: {
      epd_external_id: {
        type: ['string', 'null'],
        description: 'The `id` of the chosen candidate exactly as given, or null when no candidate is a reasonable proxy.',
      },
      confidence: { type: 'number', description: '0 to 1. ≥0.7 same material and function; 0.4-0.7 usable proxy; <0.4 poor fit.' },
      reasoning: { type: 'string', description: 'At most two sentences.' },
      needs_density: { type: 'boolean', description: 'True if converting the line quantity to the declared unit needs a density.' },
      needs_thickness: { type: 'boolean', description: 'True if converting the line quantity to the declared unit needs a thickness.' },
    },
    required: ['epd_external_id', 'confidence', 'reasoning', 'needs_density', 'needs_thickness'],
    additionalProperties: false,
  },
  schema: chooseEpdSchema,
};

const SYSTEM = `You match line items of a building's bill of quantities (Slovenian material names) to Environmental Product Declarations.
You never compute or estimate carbon values; you only write search queries and choose among the given candidates.
Prefer: the same material and strength/density class, then a generic or average EPD of that material, then the closest functional equivalent.
Prefer EPDs that declare A1-A3, are valid (not expired) and have no data-quality flags. Prefer a declared unit the line quantity converts to (m3, kg, t; m2 only for area items).
Reinforced concrete lines contain only the concrete; reinforcement steel is a separate line.`;

// ---------------------------------------------------------------------------
// Matching one material
// ---------------------------------------------------------------------------

export type MatchContext = {
  materialText: string;
  description: string;
  unit: string;
  thicknessM: number | null;
  densityKgM3: number | null;
  elementType: string | null;
  category: string | null;
  variantName: string;
  teamId: number | null;
};

export type MaterialMatch = {
  epdId: number | null;
  confidence: number;
  reasoning: string;
  status: MatchStatus;
  fromCache: boolean;
  offline: boolean;
  /** Where the candidates came from; null when the match came from match_cache. */
  epdSource: 'quarry' | 'soda4lca' | 'cache' | null;
};

type Candidate = { id: string } & Record<string, unknown>;

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    })
  );
  return out;
}

export async function makeQueries(ctx: Pick<MatchContext, 'materialText' | 'description' | 'category' | 'elementType'>, purpose = 'Find EPDs for this material.') {
  const { queries } = await callTool({
    system: SYSTEM,
    tool: makeQueriesTool,
    effort: 'low',
    maxTokens: 2000,
    content: `${purpose}\nMaterial: ${ctx.materialText}\nCategory: ${ctx.category ?? 'unknown'}\nElement: ${ctx.elementType ?? 'unknown'} – ${ctx.description}`,
  });
  return [...new Set(queries.map((q) => q.trim()))];
}

/** Searches Quarry for each query and returns up to MAX_CANDIDATES product summaries with GWP data. */
/**
 * `countries`: search once per country (Quarry's company-country filter), in the given order, so
 * the first countries fill the candidate list first. `validEpd`: only products with a valid EPD.
 */
export async function quarryCandidates(
  queries: string[],
  limit = MAX_CANDIDATES,
  opts: { countries?: string[] | null; validEpd?: boolean } = {}
) {
  const ids: number[] = [];
  for (const country of opts.countries?.length ? opts.countries : [undefined]) {
    for (const q of queries) {
      const res = await searchProducts({ q, limit: 10, document_type: 'epd', ...(country ? { country } : {}), ...(opts.validEpd ? { epd: 'valid' as const } : {}) });
      for (const item of res.items) if (!ids.includes(item.id)) ids.push(item.id);
    }
  }
  const products = await mapLimit(ids.slice(0, limit), 5, async (id) => {
    try {
      return await getProduct(id);
    } catch (e) {
      if (e instanceof QuarryUnavailableError) throw e;
      return null;
    }
  });
  return products
    .filter((p): p is NonNullable<typeof p> => p !== null)
    .map((p) => ({ raw: p, summary: summarizeCandidate(p) }))
    .filter((c) => c.summary.stages.length > 0 && !c.summary.quality_flags.includes('gwp_implausible'));
}

/**
 * soda4LCA fallback: searches process datasets by name for each query, fetches and
 * normalizes them, and returns up to `limit` candidates with GWP data.
 */
export async function soda4lcaCandidates(queries: string[], limit = MAX_CANDIDATES) {
  const seen = new Map<string, { uuid: string; version: string | null; geo: string | null }>();
  for (const q of queries) {
    for (const item of await searchProcesses(q, 10)) {
      if (!seen.has(item.uuid)) seen.set(item.uuid, { uuid: item.uuid, version: item.version ?? null, geo: item.geo ?? null });
    }
  }
  const found = await mapLimit([...seen.values()].slice(0, limit), 4, async (it) => {
    try {
      return await fetchSoda4lcaEpd(it.uuid, it.version);
    } catch (e) {
      if (e instanceof Soda4lcaUnavailableError) throw e;
      return null;
    }
  });
  return found
    .filter((n): n is NonNullable<typeof n> => n !== null)
    .map((n) => ({ normalized: n, summary: summarizeSoda4lcaCandidate(n) }))
    .filter((c) => c.summary.stages.length > 0 && !c.summary.quality_flags.includes('gwp_implausible'));
}

export async function matchMaterial(ctx: MatchContext): Promise<MaterialMatch> {
  const key = normalizeMaterialText(ctx.materialText);
  const [cached] = await db.select().from(matchCache).where(eq(matchCache.normalizedMaterialText, key));
  if (cached) {
    return {
      epdId: cached.epdId,
      confidence: cached.confidence,
      reasoning: cached.reasoning ?? '',
      status: statusForConfidence(cached.confidence, cached.epdId !== null),
      fromCache: true,
      offline: false,
      epdSource: null,
    };
  }

  const queries = await makeQueries(ctx);
  let offline = false;
  let epdSource: MaterialMatch['epdSource'] = 'quarry';
  let candidates: { summary: Candidate; resolve: () => Promise<number | null> }[] = [];
  try {
    const found = await quarryCandidates(queries);
    candidates = found.map((c) => ({
      summary: { ...c.summary, id: String(c.summary.id) },
      resolve: async () => {
        const n = normalizeQuarryProduct(c.raw);
        return n ? upsertNormalizedEpd(n) : null;
      },
    }));
  } catch (e) {
    if (!(e instanceof QuarryUnavailableError)) throw e;
    offline = true;
  }

  // Quarry offline or without usable candidates → soda4LCA.
  if (!candidates.length && soda4lcaConfigured()) {
    try {
      const found = await soda4lcaCandidates(queries);
      if (found.length) {
        epdSource = 'soda4lca';
        candidates = found.map((c) => ({ summary: c.summary, resolve: () => upsertNormalizedEpd(c.normalized) }));
      }
    } catch (e) {
      if (!(e instanceof Soda4lcaUnavailableError)) throw e;
    }
  }

  // Quarry offline and nothing from soda4LCA → EPDs already in the DB.
  if (!candidates.length && offline) {
    epdSource = 'cache';
    const seen = new Set<number>();
    for (const q of [ctx.materialText, ...queries]) {
      for (const epd of await searchCachedEpds(q, ctx.teamId)) {
        if (seen.has(epd.id) || seen.size >= MAX_CANDIDATES) continue;
        seen.add(epd.id);
        candidates.push({ summary: cacheCandidateSummary(epd), resolve: async () => epd.id });
      }
    }
  }

  let choice: ChooseEpd = { epd_external_id: null, confidence: 0, reasoning: 'No candidates with GWP data found.', needs_density: false, needs_thickness: false };
  if (candidates.length) {
    choice = await callTool({
      system: SYSTEM,
      tool: chooseEpdTool,
      maxTokens: 4000,
      content: JSON.stringify(
        {
          line_item: {
            material: ctx.materialText,
            description: ctx.description,
            unit: ctx.unit,
            thickness_m: ctx.thicknessM,
            density_kg_m3: ctx.densityKgM3,
            element_type: ctx.elementType,
            category: ctx.category,
            building_variant: ctx.variantName,
          },
          candidates: candidates.map((c) => c.summary),
        },
        null,
        1
      ),
    });
  }

  const picked = choice.epd_external_id ? candidates.find((c) => String(c.summary.id) === choice.epd_external_id) : undefined;
  const epdId = picked ? await picked.resolve() : null;
  const confidence = picked ? choice.confidence : 0;
  const reasoning = picked
    ? choice.reasoning
    : choice.epd_external_id
      ? `Model chose "${choice.epd_external_id}", which is not among the candidates; treated as no match.`
      : choice.reasoning;
  const status = statusForConfidence(confidence, epdId !== null);

  // Offline matches (soda4LCA or cache while Quarry is down) are not cached so they are retried against live Quarry later.
  if (!offline) {
    await db
      .insert(matchCache)
      .values({ normalizedMaterialText: key, epdId, confidence, reasoning })
      .onConflictDoUpdate({ target: matchCache.normalizedMaterialText, set: { epdId, confidence, reasoning, createdAt: new Date() } });
  }
  return { epdId, confidence, reasoning, status, fromCache: false, offline, epdSource };
}

// ---------------------------------------------------------------------------
// Line-item level
// ---------------------------------------------------------------------------

export function contextFor(line: LineItem, variantName: string, teamId: number | null): MatchContext {
  const raw = (line.rawJson as { row?: Record<string, unknown> })?.row ?? {};
  return {
    materialText: line.materialText,
    description: line.description,
    unit: line.unit,
    thicknessM: line.thicknessM,
    densityKgM3: line.densityKgM3,
    elementType: line.elementType,
    category: typeof raw.Kategorija === 'string' ? raw.Kategorija : null,
    variantName,
    teamId,
  };
}

export async function matchLineItem(line: LineItem, variantName: string, teamId: number | null) {
  const m = await matchMaterial(contextFor(line, variantName, teamId));
  await saveMatch([line.id], m);
  return m;
}

export async function saveMatch(lineItemIds: number[], m: Pick<MaterialMatch, 'epdId' | 'confidence' | 'reasoning' | 'status'>) {
  if (!lineItemIds.length) return;
  await db
    .insert(matches)
    .values(
      lineItemIds.map((id) => ({
        lineItemId: id,
        epdId: m.epdId,
        confidence: m.confidence,
        reasoning: m.reasoning,
        status: m.status,
        decidedStatus: m.status,
      }))
    )
    .onConflictDoNothing({ target: matches.lineItemId });
}

/** Match context of a layer: its own material, unit and thickness, the rest from its line item. */
export function contextForLayer(layer: Layer, line: LineItem, variantName: string, teamId: number | null): MatchContext {
  return {
    ...contextFor(line, variantName, teamId),
    materialText: layer.materialText,
    description: `layer ${layer.layerIndex} of: ${line.description}`,
    unit: layer.unit,
    thicknessM: layer.thicknessM,
    densityKgM3: null,
  };
}

/** Stores a match on layers that have none yet (same rule as saveMatch: never overwrites a decision). */
export async function saveLayerMatch(layerIds: number[], m: Pick<MaterialMatch, 'epdId' | 'confidence' | 'reasoning' | 'status'>) {
  if (!layerIds.length) return;
  await db
    .update(layers)
    .set({ epdId: m.epdId, confidence: m.confidence, reasoning: m.reasoning, matchStatus: m.status })
    .where(and(inArray(layers.id, layerIds), isNull(layers.matchStatus)));
}

export type UnmatchedGroup = { key: string; items: LineItem[]; layers: { layer: Layer; line: LineItem }[] };

/**
 * What still needs an EPD in a variant's latest version, grouped by normalized material text (each
 * group is matched once): line items without a match, and confirmed layers without one. A line with
 * confirmed layers is matched per layer, not as a whole.
 */
export async function groupUnmatched(variantId: number) {
  const vid = await resolveVersionId(variantId);
  const rows = await db
    .select()
    .from(lineItems)
    .where(and(eq(lineItems.variantId, variantId), eq(lineItems.modelVersionId, vid)))
    .orderBy(asc(lineItems.rowIndex));
  const ids = rows.map((r) => r.id);
  const matched = ids.length
    ? new Set((await db.select({ id: matches.lineItemId }).from(matches).where(inArray(matches.lineItemId, ids))).map((r) => r.id))
    : new Set<number>();
  const layerRows = ids.length
    ? await db.select().from(layers).where(and(inArray(layers.lineItemId, ids), eq(layers.confirmed, true))).orderBy(asc(layers.lineItemId), asc(layers.layerIndex))
    : [];
  const layered = new Set(layerRows.map((l) => l.lineItemId));
  const lineById = new Map(rows.map((r) => [r.id, r]));

  const groups = new Map<string, UnmatchedGroup>();
  const group = (text: string) => {
    const k = normalizeMaterialText(text);
    const g = groups.get(k) ?? { key: k, items: [], layers: [] };
    groups.set(k, g);
    return g;
  };
  for (const r of rows) {
    if (layered.has(r.id) || matched.has(r.id)) continue;
    group(r.materialText).items.push(r);
  }
  for (const l of layerRows) {
    if (l.matchStatus !== null) continue;
    group(l.materialText).layers.push({ layer: l, line: lineById.get(l.lineItemId)! });
  }
  const units = rows.filter((r) => !layered.has(r.id)).length + layerRows.length;
  const done = rows.filter((r) => !layered.has(r.id) && matched.has(r.id)).length + layerRows.filter((l) => l.matchStatus !== null).length;
  return { groups: [...groups.values()], total: units, matched: done };
}
