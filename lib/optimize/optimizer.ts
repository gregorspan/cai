import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { ifcElements, lineItems, matches, materialPrices, modelVersions, variantModels, variants } from '@/lib/db/schema';
import { computeLine, type EngineEpd, type EngineLine, type LineResult } from '@/lib/calc/engine';
import { callTool, type ToolSpec } from '@/lib/ai/llm';
import { getCompany, getProduct } from '@/lib/quarry/client';
import { companyCountry, normalizeQuarryProduct, quarryProductSchema } from '@/lib/quarry/normalize';
import { upsertEpd } from '@/lib/epd/store';
import { makeQueries, quarryCandidates } from '@/lib/match/matchLineItem';
import { computeForVariant, recalculateVariant, resolveVersionId } from '@/lib/variants/calc';
import { selectSwaps, type SwapOption } from './select';
import {
  allowedCountries,
  compareSwap,
  DEFAULT_SUPPLIER_FILTER,
  epdValidity,
  filterCandidates,
  todayIso,
  type FilterSummary,
  type SupplierFilter,
} from './filters';

const MAX_GROUPS = 6;

const filterSchema = z.object({
  candidates: z.array(z.object({ id: z.string(), equivalent: z.boolean(), reason: z.string().max(300) })),
});
const filterTool: ToolSpec<z.infer<typeof filterSchema>> = {
  name: 'filter_alternatives',
  description: 'For every candidate, say whether it is functionally equivalent to the current material in this building element, with a short reason.',
  inputSchema: {
    type: 'object',
    properties: {
      candidates: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            equivalent: { type: 'boolean' },
            reason: { type: 'string', description: 'One short sentence.' },
          },
          required: ['id', 'equivalent', 'reason'],
          additionalProperties: false,
        },
      },
    },
    required: ['candidates'],
    additionalProperties: false,
  },
  schema: filterSchema,
};

export const priceKey = (epd: { source: string; externalId: string }) => `${epd.source}:${epd.externalId}`;

type Group = { key: string; materialText: string; lines: LineResult[]; engineLines: EngineLine[]; currentKg: number; current: EngineEpd };

function groupHotspots(lines: LineResult[], engineLines: EngineLine[]): Group[] {
  const byId = new Map(engineLines.map((l) => [l.lineItemId, l]));
  const groups = new Map<string, Group>();
  for (const l of lines) {
    if (!l.included || !l.epd || l.a1a3 === null) continue;
    const key = `${l.materialText}|${l.epd.externalId}`;
    const g = groups.get(key) ?? { key, materialText: l.materialText, lines: [], engineLines: [], currentKg: 0, current: l.epd };
    g.lines.push(l);
    g.engineLines.push(byId.get(l.lineItemId)!);
    g.currentKg += l.a1a3;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.currentKg - a.currentKg).slice(0, MAX_GROUPS);
}

/** Country of a candidate: from its EPD/product company, else get_company (null when unknown). */
async function candidateCountry(raw: unknown, known: string | null): Promise<string | null> {
  if (known) return known;
  const companyId = quarryProductSchema.safeParse(raw).data?.company?.id;
  if (!companyId) return null;
  try {
    return companyCountry(await getCompany(companyId));
  } catch {
    return null;
  }
}

export async function optimizeVariant(
  variantId: number,
  teamId: number,
  targetPct: number,
  supplier: SupplierFilter = DEFAULT_SUPPLIER_FILTER,
  today: string = todayIso()
) {
  const { data, result } = await computeForVariant(variantId, { allStages: true });
  const totalKg = result.totals['A1-A3'];
  const groups = groupHotspots(result.lines, data.lines);
  const prices = await db.select().from(materialPrices).where(eq(materialPrices.teamId, teamId));
  const price = (key: string, unit: string) => prices.find((p) => p.materialKey === key && p.unit === unit)?.eurPerUnit ?? null;

  const options: SwapOption[] = [];
  const errors: string[] = [];
  const filtered: FilterSummary = { kept: 0, country: 0, expired: 0, validity_unknown: 0 };
  const countries = allowedCountries(supplier);
  for (const g of groups) {
    try {
      const first = g.lines[0];
      const queries = await makeQueries(
        { materialText: g.materialText, description: first.description, category: g.current.productName, elementType: first.elementType },
        `Find lower-carbon alternative products with the same function as "${g.current.productName}" (e.g. lower-clinker cement, recycled content, bio-based). Include at least one query for the material itself.`
      );
      const currentProductId = g.current.externalId.split(':')[0];
      const found = (await quarryCandidates(queries, 12, { countries, validEpd: true })).filter((c) => String(c.summary.id) !== currentProductId);
      // Plain-code filters before the LLM sees anything: supplier country and EPD valid today.
      const withCountry = await Promise.all(found.map(async (c) => ({ ...c, country: await candidateCountry(c.raw, c.summary.country) })));
      const { kept: cands, summary } = filterCandidates(withCountry, (c) => ({ country: c.country, validUntil: c.summary.valid_until }), supplier, today);
      for (const k of Object.keys(filtered) as (keyof FilterSummary)[]) filtered[k] += summary[k];
      if (!cands.length) continue;
      const verdict = await callTool({
        system: 'You review substitution candidates for a building material. Mark a candidate equivalent only if it can replace the current material in the same element with the same function (structure, insulation, finish…). Do not judge carbon; that is computed elsewhere.',
        tool: filterTool,
        maxTokens: 6000,
        content: JSON.stringify({
          current: { material: g.materialText, element: first.elementType, description: first.description, epd: g.current.productName },
          candidates: cands.map((c) => ({ ...c.summary, country: c.country, id: String(c.summary.id) })),
        }),
      });
      for (const v of verdict.candidates) {
        if (!v.equivalent) continue;
        const cand = cands.find((c) => String(c.summary.id) === v.id);
        if (!cand) continue;
        const n = normalizeQuarryProduct(cand.raw);
        if (!n) continue;
        const alt: EngineEpd = { ...n.epd, manufacturerCountry: n.epd.manufacturerCountry ?? cand.country, stages: n.stages };
        const validity = epdValidity(alt.validUntil, today);
        if (!validity.valid) continue; // the chosen document may differ from the summary's; check again
        const altLines = g.engineLines.map((el) => computeLine({ ...el, match: { status: 'confirmed', confidence: 1, epd: alt } }));
        // Only swaps whose units convert cleanly; A4 counted the same way on both sides.
        const cmp = compareSwap(g.lines, altLines);
        if (!cmp) continue;
        // Cost delta only when both prices exist (per line unit).
        let cost = 0;
        const missing = new Set<string>();
        for (const el of g.engineLines) {
          const pc = price(priceKey(g.current), el.unit);
          const pa = price(priceKey(alt), el.unit);
          if (pc === null) missing.add(`${g.current.productName} (€/${el.unit})`);
          if (pa === null) missing.add(`${alt.productName} (€/${el.unit})`);
          if (pc !== null && pa !== null) cost += el.quantity * (pa - pc);
        }
        options.push({
          groupKey: g.key,
          materialText: g.materialText,
          lineItemIds: g.lines.map((l) => l.lineItemId),
          currentKg: cmp.currentKg,
          current: {
            externalId: g.current.externalId,
            productName: g.current.productName,
            source: g.current.source,
            manufacturer: g.current.manufacturer ?? null,
            country: g.current.manufacturerCountry ?? null,
          },
          alternative: {
            externalId: alt.externalId,
            productName: alt.productName,
            source: 'quarry',
            quarryProductId: Number(v.id),
            reason: v.reason,
            manufacturer: alt.manufacturer ?? null,
            country: alt.manufacturerCountry ?? null,
            validUntil: validity.validUntil,
            validDaysLeft: validity.daysLeft,
            validityLabel: validity.label,
          },
          alternativeKg: cmp.alternativeKg,
          basis: cmp.basis,
          basisNote: cmp.note,
          costDeltaEur: missing.size ? null : cost,
          missingPrices: [...missing],
        });
      }
    } catch (e) {
      errors.push(`${g.materialText}: ${(e as Error).message}`);
    }
  }
  return {
    totalKg,
    targetPct,
    supplier,
    today,
    candidatesFiltered: filtered,
    ...selectSwaps(options, totalKg, targetPct),
    errors,
    hotspotGroups: groups.map((g) => ({ material: g.materialText, epd: g.current.productName, kg: g.currentKg })),
  };
}

export const applySwapsSchema = z.object({
  swaps: z.array(z.object({ lineItemIds: z.array(z.number().int()).min(1), quarryProductId: z.number().int() })).min(1),
});

/** Copies a variant into "<name> – optimized" and applies the swapped EPDs (status confirmed). */
export async function createOptimizedVariant(variantId: number, swaps: z.infer<typeof applySwapsSchema>['swaps']) {
  // Resolve EPDs first (network), then write everything in one transaction.
  const epdBySwap: number[] = [];
  for (const s of swaps) {
    const n = normalizeQuarryProduct(await getProduct(s.quarryProductId));
    if (!n) throw new Error(`Quarry product ${s.quarryProductId} has no GWP data`);
    const validity = epdValidity(n.epd.validUntil);
    if (!validity.valid) throw new Error(`The EPD of ${n.epd.productName} is not valid today (${validity.label}); run the optimizer again`);
    epdBySwap.push(await upsertEpd(n.epd, n.stages));
  }
  const [src] = await db.select().from(variants).where(eq(variants.id, variantId));
  // Copy the latest version only; the new variant starts at version 1.
  const srcVersionId = await resolveVersionId(variantId);
  const [srcVersion] = await db.select().from(modelVersions).where(eq(modelVersions.id, srcVersionId));
  const srcLines = await db.select().from(lineItems).where(and(eq(lineItems.variantId, variantId), eq(lineItems.modelVersionId, srcVersionId)));
  const srcMatches = srcLines.length ? await db.select().from(matches).where(inArray(matches.lineItemId, srcLines.map((l) => l.id))) : [];
  const srcEls = await db.select().from(ifcElements).where(and(eq(ifcElements.variantId, variantId), eq(ifcElements.modelVersionId, srcVersionId)));

  const newId = await db.transaction(async (tx) => {
    const [v] = await tx
      .insert(variants)
      .values({ projectId: src.projectId, name: `${src.name} – optimized`, boqFilename: src.boqFilename, ifcFilename: src.ifcFilename, ifcWarning: src.ifcWarning, status: 'matching' })
      .returning();
    const [ver] = await tx
      .insert(modelVersions)
      .values({
        variantId: v.id,
        versionNumber: 1,
        sourceFileName: srcVersion?.sourceFileName ?? src.boqFilename ?? '(unknown)',
        sourceFileHash: srcVersion?.sourceFileHash ?? 'unknown',
        note: `Optimized copy of ${src.name}${srcVersion ? ` v${srcVersion.versionNumber}` : ''}`,
      })
      .returning();
    const idMap = new Map<number, number>();
    for (const l of srcLines) {
      const { id, variantId: _v, modelVersionId: _mv, ...rest } = l;
      const [n] = await tx.insert(lineItems).values({ ...rest, variantId: v.id, modelVersionId: ver.id }).returning({ id: lineItems.id });
      idMap.set(id, n.id);
    }
    const swapFor = new Map<number, number>();
    swaps.forEach((s, i) => s.lineItemIds.forEach((lid) => swapFor.set(lid, epdBySwap[i])));
    for (const m of srcMatches) {
      const swapped = swapFor.get(m.lineItemId);
      await tx.insert(matches).values({
        lineItemId: idMap.get(m.lineItemId)!,
        epdId: swapped ?? m.epdId,
        confidence: swapped ? 1 : m.confidence,
        reasoning: swapped ? 'Swapped by the optimizer (user-applied).' : m.reasoning,
        status: swapped ? 'confirmed' : m.status,
        decidedStatus: swapped ? 'confirmed' : m.decidedStatus,
      });
    }
    const [model] = await tx.select().from(variantModels).where(eq(variantModels.variantId, variantId));
    if (model) await tx.insert(variantModels).values({ variantId: v.id, filename: model.filename, data: model.data });
    if (srcEls.length) {
      await tx.insert(ifcElements).values(
        srcEls.map(({ id: _id, variantId: _v, modelVersionId: _mv, lineItemId, ...rest }) => ({ ...rest, variantId: v.id, modelVersionId: ver.id, lineItemId: lineItemId ? idMap.get(lineItemId) ?? null : null }))
      );
    }
    return v.id;
  });
  await recalculateVariant(newId);
  await db.update(variants).set({ status: 'ready' }).where(and(eq(variants.id, newId)));
  return newId;
}
