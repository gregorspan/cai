/**
 * Assistant tools (issue #11). Plain, tested code: the LLM picks a tool and its arguments, these
 * functions read the ledger and the engine and return the numbers. Every tool is scoped to the
 * caller's team: a variant, line item or EPD of another team is answered as "not found", exactly
 * like one that does not exist. No tool writes anything; `run_optimizer` only proposes swaps and
 * applying them stays an explicit user action (the existing apply-swaps endpoint).
 */
import { z } from 'zod';
import { STAGES, type LineResult, type Stage, type VariantResult } from '@/lib/calc/engine';
import type { ResultHistoryEntry } from '@/lib/variants/calc';
import type { EpdWithStages } from '@/lib/epd/store';
import type { SelectedSwap } from '@/lib/optimize/select';
import { currentQualityFlags, todayIso } from '@/lib/epd/quality';
import { refOf } from './grounding';

/** What the tools may read. Production: `lib/assistant/data.ts`; tests: in-memory fakes. */
export interface AssistantData {
  /** Variant with its owning team, or null if it does not exist. */
  variant(variantId: number): Promise<{ id: number; teamId: number; projectId: number; projectName: string; name: string; status: string; gfaM2: number | null } | null>;
  /** Engine result of the latest model version (plan stage limit applied). */
  compute(variantId: number, allStages: boolean): Promise<{ result: VariantResult; versionId: number; versionNumber: number | null }>;
  lineItem(lineItemId: number): Promise<{ id: number; variantId: number; modelVersionId: number | null } | null>;
  /** Stored result rows of one line (all versions of the ledger for that line), newest first. */
  ledger(variantId: number, modelVersionId: number, lineItemId: number): Promise<ResultHistoryEntry[]>;
  epd(epdId: number): Promise<EpdWithStages | null>;
  /** The optimizer's proposal; reads only. */
  optimize(variantId: number, teamId: number, targetPct: number): Promise<OptimizerProposal>;
}

export type OptimizerProposal = {
  totalKg: number;
  targetPct: number;
  swaps: SelectedSwap[];
  otherOptions: SelectedSwap[];
  savedKg: number;
  achievedPct: number;
  targetReached: boolean;
  errors: string[];
};

export type ToolContext = {
  teamId: number;
  /** the variant whose page the chat is on */
  variantId: number;
  allStages: boolean;
  optimizer: boolean;
};

export type Citation = { ref: string; label: string; href: string | null };

export class NotFoundError extends Error {}

const STAGES_FREE: Stage[] = ['A1-A3'];

// ---------------------------------------------------------------------------
// Tool declarations (shown to the model) and argument schemas (checked in code)
// ---------------------------------------------------------------------------

const id = z.number().int().positive();
const schemas = {
  get_variant_summary: z.object({ variant_id: id.nullish() }),
  get_line_items: z.object({
    variant_id: id.nullish(),
    text: z.string().max(100).nullish(),
    element_type: z.string().max(100).nullish(),
    included: z.boolean().nullish(),
    sort: z.enum(['a1a3_desc', 'row']).nullish(),
    limit: z.number().int().min(1).max(50).nullish(),
  }),
  get_ledger_entry: z.object({ line_item_id: id }),
  get_epd: z.object({ epd_id: id }),
  compare_variants: z.object({ variant_a: id, variant_b: id }),
  run_optimizer: z.object({ target_pct: z.number().min(1).max(90) }),
};
export type ToolName = keyof typeof schemas;
export const TOOL_NAMES = Object.keys(schemas) as ToolName[];

const int = { type: 'integer' };
export const TOOL_DECLARATIONS: { name: ToolName; description: string; parameters: Record<string, unknown> }[] = [
  {
    name: 'get_variant_summary',
    description: 'Totals (kg CO2e), coverage, top hotspots, breakdown by element type and material, and excluded lines of a variant (default: the variant the user is looking at).',
    parameters: { type: 'object', properties: { variant_id: { ...int, description: 'Omit for the current variant.' } } },
  },
  {
    name: 'get_line_items',
    description: 'Line items of a variant with their kg CO2e, share of the total, EPD and status. Filter by text (material/description), element type (e.g. "IfcWall") or whether they are counted.',
    parameters: {
      type: 'object',
      properties: {
        variant_id: { ...int, description: 'Omit for the current variant.' },
        text: { type: 'string', description: 'Case-insensitive words that must appear in the material, description or element type.' },
        element_type: { type: 'string' },
        included: { type: 'boolean', description: 'true = only counted lines, false = only excluded lines.' },
        sort: { type: 'string', enum: ['a1a3_desc', 'row'] },
        limit: { ...int, description: '1–50, default 20.' },
      },
    },
  },
  {
    name: 'get_ledger_entry',
    description: 'How one line item\'s carbon was calculated: quantity, unit conversion, EPD values per stage, layers, and the stored result rows (method and calculation version, date).',
    parameters: { type: 'object', properties: { line_item_id: int }, required: ['line_item_id'] },
  },
  {
    name: 'get_epd',
    description: 'One EPD: product, manufacturer, declared unit, GWP per declared unit per stage, validity, scheme, standard and data-quality flags.',
    parameters: { type: 'object', properties: { epd_id: int }, required: ['epd_id'] },
  },
  {
    name: 'compare_variants',
    description: 'Compares two variants: totals, difference (b − a) in kg and %, and the materials and element types whose carbon differs most.',
    parameters: { type: 'object', properties: { variant_a: int, variant_b: int }, required: ['variant_a', 'variant_b'] },
  },
  {
    name: 'run_optimizer',
    description: 'What-if: proposes lower-carbon EPD swaps for the current variant\'s biggest sources to cut A1-A3 by target_pct. Nothing is saved; the user can apply the proposal with the Apply button. Slow (up to a few minutes).',
    parameters: { type: 'object', properties: { target_pct: { type: 'number', description: '1–90' } }, required: ['target_pct'] },
  },
];

// ---------------------------------------------------------------------------
// Toolbox: executes tool calls for one request and remembers what can be cited
// ---------------------------------------------------------------------------

const share = (kg: number | null, total: number) => (kg !== null && total > 0 ? (kg / total) * 100 : null);

export function createToolbox(ctx: ToolContext, data: AssistantData) {
  const citations = new Map<string, Citation>();
  const results: unknown[] = [];
  let proposal: OptimizerProposal | null = null;
  const computed = new Map<number, ReturnType<AssistantData['compute']>>();
  const today = todayIso();

  const variantHref = (v: { id: number; projectId: number }) => `/projects/${v.projectId}/variants/${v.id}`;
  const cite = (c: Citation) => {
    const old = citations.get(c.ref);
    if (!old || (!old.href && c.href)) citations.set(c.ref, c);
    return c.ref;
  };

  /** The variant if it belongs to the caller's team; otherwise "not found" (no existence leak). */
  async function ownVariant(variantId: number) {
    const v = await data.variant(variantId);
    if (!v || v.teamId !== ctx.teamId) throw new NotFoundError(`Variant ${variantId} not found.`);
    cite({ ref: refOf('variant', v.id), label: v.name, href: variantHref(v) });
    return v;
  }

  function compute(variantId: number) {
    if (!computed.has(variantId)) computed.set(variantId, data.compute(variantId, ctx.allStages));
    return computed.get(variantId)!;
  }

  function epdRef(e: { id?: number; productName: string; sourceUrl?: string | null } | null) {
    if (!e || e.id === undefined) return null;
    return { ref: cite({ ref: refOf('epd', e.id), label: e.productName, href: e.sourceUrl ?? null }), name: e.productName };
  }

  function lineSummary(v: { id: number; projectId: number }, l: LineResult, total: number) {
    return {
      ref: cite({ ref: refOf('line', l.lineItemId), label: `row ${l.rowIndex} · ${l.materialText}`, href: `${variantHref(v)}?tab=materials#line-${l.lineItemId}` }),
      line_item_id: l.lineItemId,
      row: l.rowIndex,
      material: l.materialText,
      description: l.description,
      element_type: l.elementType,
      quantity: l.quantity,
      unit: l.unit,
      a1a3_kg_co2e: l.a1a3,
      ...(ctx.allStages ? { a_to_c_kg_co2e: l.aToC, d_kg_co2e: l.d } : {}),
      share_of_a1a3_total_pct: l.included ? share(l.a1a3, total) : null,
      counted: l.included,
      exclusion_reason: l.exclusionReason,
      epd: epdRef(l.epd),
      layers: l.layers?.map((p) => ({ layer: p.layerIndex, material: p.materialText, quantity: p.quantity, unit: p.unit, a1a3_kg_co2e: p.a1a3, epd: epdRef(p.epd) })),
    };
  }

  async function lines(variantId: number) {
    const v = await ownVariant(variantId);
    const c = await compute(v.id);
    return { v, ...c };
  }

  const tools: { [K in ToolName]: (args: z.infer<(typeof schemas)[K]>) => Promise<Record<string, unknown>> } = {
    async get_variant_summary({ variant_id }) {
      const { v, result, versionNumber } = await lines(variant_id ?? ctx.variantId);
      const total = result.totals['A1-A3'];
      const breakdown = (rows: VariantResult['byMaterial']) => rows.slice(0, 15).map((b) => ({ key: b.key, a1a3_kg_co2e: b.a1a3, share_pct: share(b.a1a3, total), lines: b.lines }));
      return {
        variant: { ref: refOf('variant', v.id), name: v.name, project: v.projectName, status: v.status, model_version: versionNumber, gross_floor_area_m2: v.gfaM2 },
        stages_available: ctx.allStages ? 'all declared stages' : 'A1-A3 only (free plan; other stages need the Studio plan)',
        totals_kg_co2e: {
          'A1-A3': total,
          ...(ctx.allStages ? { 'A-C_declared': result.totals['A-C_declared'], D_separate: result.totals.D } : {}),
          per_m2_a1a3: result.totals.perM2A1A3,
        },
        coverage: { lines_total: result.coverage.linesTotal, lines_counted: result.coverage.linesIncluded, pct_counted: result.coverage.pctIncluded },
        hotspots: result.hotspots.map((l) => lineSummary(v, l, total)),
        by_element_type: breakdown(result.byElementType),
        by_material: breakdown(result.byMaterial),
        excluded_lines: result.excluded.length,
        excluded_examples: result.excluded.slice(0, 10).map((e) => ({
          ref: cite({ ref: refOf('line', e.lineItemId), label: `row ${e.rowIndex} · ${e.materialText}`, href: `${variantHref(v)}?tab=materials#line-${e.lineItemId}` }),
          row: e.rowIndex,
          material: e.materialText,
          reason: e.reason,
        })),
      };
    },

    async get_line_items({ variant_id, text, element_type, included, sort, limit }) {
      const { v, result } = await lines(variant_id ?? ctx.variantId);
      const total = result.totals['A1-A3'];
      const words = (text ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      let rows = result.lines.filter((l) => {
        const hay = `${l.materialText} ${l.description} ${l.elementType ?? ''}`.toLowerCase();
        if (words.some((w) => !hay.includes(w))) return false;
        if (element_type && (l.elementType ?? '').toLowerCase() !== element_type.toLowerCase()) return false;
        if (included !== null && included !== undefined && l.included !== included) return false;
        return true;
      });
      if ((sort ?? 'a1a3_desc') === 'a1a3_desc') rows = [...rows].sort((a, b) => (b.a1a3 ?? -1) - (a.a1a3 ?? -1) || a.rowIndex - b.rowIndex);
      const n = limit ?? 20;
      return {
        variant: refOf('variant', v.id),
        matching_lines: rows.length,
        shown: Math.min(n, rows.length),
        matching_a1a3_kg_co2e: rows.filter((l) => l.included).reduce((a, l) => a + (l.a1a3 ?? 0), 0),
        lines: rows.slice(0, n).map((l) => lineSummary(v, l, total)),
      };
    },

    async get_ledger_entry({ line_item_id }) {
      const li = await data.lineItem(line_item_id);
      if (!li) throw new NotFoundError(`Line item ${line_item_id} not found.`);
      const v = await ownVariant(li.variantId).catch(() => {
        throw new NotFoundError(`Line item ${line_item_id} not found.`);
      });
      const { result, versionId } = await compute(v.id);
      const l = result.lines.find((x) => x.lineItemId === line_item_id);
      const stored = li.modelVersionId === null ? [] : await data.ledger(v.id, li.modelVersionId, line_item_id);
      const shownStages = ctx.allStages ? STAGES : STAGES_FREE;
      const ledgerRows = stored
        .filter((r) => shownStages.includes(r.stage))
        .map((r) => ({
          stage: r.stage,
          kg_co2e: r.kgCo2e,
          current: r.isCurrent,
          method_version: r.methodVersion,
          calc_version: r.calcVersion,
          epd: r.epdId === null ? null : refOf('epd', r.epdId),
          calculated_at: r.createdAt.toISOString().slice(0, 10),
          superseded_at: r.supersededAt ? r.supersededAt.toISOString().slice(0, 10) : null,
        }));
      for (const r of ledgerRows) if (r.epd) cite({ ref: r.epd, label: `EPD ${r.epd.slice(4)}`, href: null });
      if (!l) {
        return {
          line_item_id,
          note: li.modelVersionId !== versionId ? 'This line belongs to an older model version; only its stored results are shown.' : 'Line not found in the latest calculation.',
          stored_results: ledgerRows,
        };
      }
      return {
        line: lineSummary(v, l, result.totals['A1-A3']),
        formula: 'kg CO2e (stage) = quantity × conversion factor × GWP per declared unit ÷ declared unit amount',
        calculation: {
          quantity: l.quantity,
          unit: l.unit,
          thickness_m: l.thicknessM,
          density_kg_m3: l.densityKgM3,
          conversion_factor: l.conversion.factor,
          conversion_note: l.conversion.note || null,
          quantity_in_declared_unit: l.quantityInDeclaredUnit,
          epd: epdRef(l.epd),
          declared_unit: l.epd ? `${l.epd.declaredUnitAmount} ${l.epd.declaredUnit}` : null,
          stages: l.stages.map((s) => ({ stage: s.stage, gwp_per_declared_unit: l.layers ? null : s.gwpPerDeclaredUnit, kg_co2e: s.kgCo2e })),
          undeclared_stages: shownStages.filter((s) => !l.declaredStages.includes(s)),
        },
        stored_results: ledgerRows,
      };
    },

    async get_epd({ epd_id }) {
      const e = await data.epd(epd_id);
      // Team-uploaded EPDs are private to their team; shared EPDs (Quarry, soda4LCA) are visible to all.
      if (!e || (e.teamId !== null && e.teamId !== ctx.teamId)) throw new NotFoundError(`EPD ${epd_id} not found.`);
      const shownStages = ctx.allStages ? STAGES : STAGES_FREE;
      return {
        ref: cite({ ref: refOf('epd', e.id), label: e.productName, href: e.sourceUrl }),
        product: e.productName,
        manufacturer: e.manufacturer,
        manufacturer_country: e.manufacturerCountry,
        source: e.source,
        epd_number: e.documentCode,
        scheme: e.scheme,
        standard: e.standard,
        declared_unit: `${e.declaredUnitAmount} ${e.declaredUnit}`,
        density_kg_m3: e.densityKgM3,
        valid_until: e.validUntil,
        source_url: e.sourceUrl,
        confirmed: e.confirmed,
        quality_flags: currentQualityFlags(e.qualityFlags, e.validUntil, today),
        gwp_total_per_declared_unit: Object.fromEntries(shownStages.filter((s) => e.stages[s] !== undefined).map((s) => [s, e.stages[s]])),
        undeclared_stages: shownStages.filter((s) => e.stages[s] === undefined),
      };
    },

    async compare_variants({ variant_a, variant_b }) {
      const a = await lines(variant_a);
      const b = await lines(variant_b);
      const diff = (pick: (r: VariantResult) => VariantResult['byMaterial']) => {
        const keys = new Set([...pick(a.result), ...pick(b.result)].map((x) => x.key));
        return [...keys]
          .map((key) => {
            const ka = pick(a.result).find((x) => x.key === key)?.a1a3 ?? 0;
            const kb = pick(b.result).find((x) => x.key === key)?.a1a3 ?? 0;
            return { key, a_kg_co2e: ka, b_kg_co2e: kb, difference_kg_co2e: kb - ka };
          })
          .sort((x, y) => Math.abs(y.difference_kg_co2e) - Math.abs(x.difference_kg_co2e))
          .slice(0, 10);
      };
      const ta = a.result.totals['A1-A3'];
      const tb = b.result.totals['A1-A3'];
      const side = (x: typeof a) => ({
        ref: refOf('variant', x.v.id),
        name: x.v.name,
        a1a3_kg_co2e: x.result.totals['A1-A3'],
        ...(ctx.allStages ? { a_to_c_declared_kg_co2e: x.result.totals['A-C_declared'] } : {}),
        per_m2_a1a3: x.result.totals.perM2A1A3,
        lines_counted: x.result.coverage.linesIncluded,
        lines_total: x.result.coverage.linesTotal,
      });
      return {
        a: side(a),
        b: side(b),
        a1a3_difference_kg_co2e: tb - ta,
        a1a3_difference_pct_of_a: ta > 0 ? ((tb - ta) / ta) * 100 : null,
        by_material: diff((r) => r.byMaterial),
        by_element_type: diff((r) => r.byElementType),
      };
    },

    async run_optimizer({ target_pct }) {
      if (!ctx.optimizer) return { error: 'The optimizer is part of the Studio plan; it cannot run on this team\'s plan.' };
      const v = await ownVariant(ctx.variantId);
      const p = await data.optimize(v.id, ctx.teamId, target_pct);
      proposal = p;
      const swap = (s: SelectedSwap) => ({
        material: s.materialText,
        lines: s.lineItemIds.map((lid) => cite({ ref: refOf('line', lid), label: `${s.materialText} (line ${lid})`, href: `${variantHref(v)}?tab=materials#line-${lid}` })),
        current_epd: s.current?.productName ?? null,
        alternative_epd: s.alternative.productName,
        alternative_manufacturer: s.alternative.manufacturer ?? null,
        alternative_country: s.alternative.country ?? null,
        why_equivalent: s.alternative.reason,
        current_kg_co2e: s.currentKg,
        alternative_kg_co2e: s.alternativeKg,
        saved_kg_co2e: s.savedKg,
        saved_pct_of_total: s.pctOfTotal,
        includes_a4_transport: !!s.transportCounted,
      });
      return {
        variant: refOf('variant', v.id),
        what_if: 'Proposal only. Nothing was saved. The user can click "Apply" to create an optimized copy of the variant.',
        total_a1a3_kg_co2e: p.totalKg,
        target_pct: p.targetPct,
        saved_kg_co2e: p.savedKg,
        achieved_pct: p.achievedPct,
        target_reached: p.targetReached,
        swaps: p.swaps.map(swap),
        other_options: p.otherOptions.slice(0, 5).map(swap),
        errors: p.errors,
      };
    },
  };

  /** Runs one model tool call. Unknown tools and invalid arguments come back as `{ error }`. */
  async function execute(call: { name: string; args: Record<string, unknown> }): Promise<Record<string, unknown>> {
    if (!(TOOL_NAMES as string[]).includes(call.name)) return { error: `Unknown tool ${call.name}.` };
    const name = call.name as ToolName;
    const parsed = schemas[name].safeParse(call.args ?? {});
    if (!parsed.success) return { error: `Invalid arguments: ${parsed.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join('; ')}` };
    let out: Record<string, unknown>;
    try {
      out = await (tools[name] as (a: unknown) => Promise<Record<string, unknown>>)(parsed.data);
    } catch (e) {
      if (e instanceof NotFoundError) return { error: e.message };
      throw e;
    }
    if (!('error' in out)) results.push(out);
    return out;
  }

  return {
    execute,
    /** Every tool result of this request (the grounding check runs against these). */
    results: () => results,
    citations: () => citations,
    /** The last optimizer proposal, for the Apply button. */
    proposal: () => proposal,
  };
}
export type Toolbox = ReturnType<typeof createToolbox>;
