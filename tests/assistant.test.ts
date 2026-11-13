import { describe, expect, it, vi } from 'vitest';
import type { Content } from '@google/genai';
import { computeVariant, type EngineEpd, type EngineLine } from '@/lib/calc/engine';
import { checkGrounding, isGrounded, numbersInAnswer, sentences } from '@/lib/assistant/grounding';
import { createToolbox, type AssistantData, type OptimizerProposal, type ToolContext } from '@/lib/assistant/tools';
import { askAssistant } from '@/lib/assistant/assistant';
import { runToolLoop, type GenerateFn } from '@/lib/ai/llm';
import type { EpdWithStages } from '@/lib/epd/store';
import type { ResultHistoryEntry } from '@/lib/variants/calc';

// ---------------------------------------------------------------------------
// Fakes: two teams. Team 1 owns variants 10 and 11, team 2 owns variant 20.
// ---------------------------------------------------------------------------

const concrete: EngineEpd = {
  id: 7, source: 'quarry', externalId: '1:a', productName: 'Concrete C25/30', declaredUnit: 'm3', declaredUnitAmount: 1,
  densityKgM3: 2400, sourceUrl: 'https://example.org/epd/7', stages: { 'A1-A3': 250, A4: 5, D: -10 },
};
const line = (lineItemId: number, rowIndex: number, materialText: string, elementType: string, quantity: number, epd: EngineEpd | null): EngineLine => ({
  lineItemId, rowIndex, description: `${elementType} ${materialText}`, materialText, elementType, quantity, unit: 'm3',
  match: epd ? { status: 'confirmed', confidence: 1, epd } : null,
});
const LINES: Record<number, EngineLine[]> = {
  10: [line(1, 1, 'Concrete', 'IfcWall', 10, concrete), line(2, 2, 'Concrete', 'IfcSlab', 20, concrete), line(3, 3, 'Brick', 'IfcWall', 5, null)],
  11: [line(4, 1, 'Concrete', 'IfcSlab', 12, concrete)],
  20: [line(5, 1, 'Concrete', 'IfcSlab', 99, concrete)],
};
const VARIANTS: Record<number, NonNullable<Awaited<ReturnType<AssistantData['variant']>>>> = {
  10: { id: 10, teamId: 1, projectId: 100, projectName: 'House', name: 'Concrete', status: 'ready', gfaM2: null },
  11: { id: 11, teamId: 1, projectId: 100, projectName: 'House', name: 'Timber', status: 'ready', gfaM2: null },
  20: { id: 20, teamId: 2, projectId: 200, projectName: 'Other team', name: 'Secret', status: 'ready', gfaM2: null },
};
const lineVariant = (id: number) => Number(Object.entries(LINES).find(([, ls]) => ls.some((l) => l.lineItemId === id))?.[0]);
const epdRow = (id: number, teamId: number | null): EpdWithStages =>
  ({
    id, teamId, productName: id === 7 ? 'Concrete C25/30' : 'Private PDF EPD', manufacturer: 'Beton d.o.o.', manufacturerCountry: 'SI', source: 'quarry',
    documentCode: 'S-P-1', scheme: 'ZAG', standard: 'EN 15804+A2', declaredUnit: 'm3', declaredUnitAmount: 1, densityKgM3: 2400,
    validUntil: '2099-01-01', sourceUrl: `https://example.org/epd/${id}`, confirmed: true, qualityFlags: [],
    stages: { 'A1-A3': 250, A4: 5, D: -10 }, stagePages: {}, split: {},
  }) as unknown as EpdWithStages;

const proposal: OptimizerProposal = {
  totalKg: 7500, targetPct: 20, savedKg: 1500, achievedPct: 20, targetReached: true, errors: [], otherOptions: [],
  swaps: [{
    groupKey: 'Concrete|1:a', materialText: 'Concrete', lineItemIds: [1, 2], currentKg: 7500, alternativeKg: 6000, savedKg: 1500, pctOfTotal: 20,
    current: { externalId: '1:a', productName: 'Concrete C25/30', source: 'quarry' },
    alternative: { externalId: '9:b', productName: 'Low-clinker concrete', source: 'quarry', quarryProductId: 9, reason: 'Same strength class.' },
    costDeltaEur: null, missingPrices: [],
  }],
};

function fakeData() {
  const calls: string[] = [];
  const ledgerRow: ResultHistoryEntry = {
    id: 1, stage: 'A1-A3', kgCo2e: 2500, calcVersion: '1.1.0', methodVersion: 'a1-d/v1', epdId: 7, epdVersion: null,
    isCurrent: true, createdAt: new Date('2026-11-01T10:00:00Z'), supersededAt: null,
  };
  const data: AssistantData = {
    async variant(id) {
      calls.push(`variant:${id}`);
      return VARIANTS[id] ?? null;
    },
    async compute(id, allStages) {
      calls.push(`compute:${id}`);
      return { result: computeVariant(limitStagesForTest(LINES[id] ?? [], allStages)), versionId: id * 10, versionNumber: 1 };
    },
    async lineItem(id) {
      const v = lineVariant(id);
      return Number.isNaN(v) ? null : { id, variantId: v, modelVersionId: v * 10 };
    },
    async ledger(_v, _mv, lineItemId) {
      calls.push(`ledger:${lineItemId}`);
      return lineItemId === 1 ? [ledgerRow, { ...ledgerRow, id: 2, stage: 'A4', kgCo2e: 50 }] : [];
    },
    async epd(id) {
      return id === 7 ? epdRow(7, null) : id === 8 ? epdRow(8, 2) : null;
    },
    async optimize(variantId, teamId, targetPct) {
      calls.push(`optimize:${variantId}:${teamId}:${targetPct}`);
      return proposal;
    },
  };
  return { data, calls };
}

/** Free plan: A1-A3 only (as `limitStages` in lib/variants/calc does). */
const limitStagesForTest = (lines: EngineLine[], allStages: boolean): EngineLine[] =>
  allStages ? lines : lines.map((l) => (l.match?.epd ? { ...l, match: { ...l.match, epd: { ...l.match.epd, stages: { 'A1-A3': l.match.epd.stages['A1-A3'] } } } } : l));

const team1: ToolContext = { teamId: 1, variantId: 10, allStages: true, optimizer: true };

// ---------------------------------------------------------------------------

describe('grounding check', () => {
  it('reads numbers but not stage names, units, citation ids or list markers', () => {
    const nums = numbersInAnswer('1. A1-A3 of 12,345.6 kg CO2e in 10 m3 [[line:42]] (EN 15804+A2).').map((n) => n.raw);
    expect(nums).toEqual(['12,345.6', '10', '15804']);
  });

  it('accepts a tool number as written, rounded, or in tonnes; rejects others', () => {
    const pool = [12345.678, 7500];
    expect(isGrounded({ value: 12345.678, decimals: 3 }, pool)).toBe(true);
    expect(isGrounded({ value: 12346, decimals: 0 }, pool)).toBe(true);
    expect(isGrounded({ value: 12.3, decimals: 1 }, pool)).toBe(true); // tonnes
    expect(isGrounded({ value: 12300, decimals: 0 }, pool)).toBe(true); // rounded to hundreds
    expect(isGrounded({ value: 7.5, decimals: 1 }, pool)).toBe(true);
    expect(isGrounded({ value: 12400, decimals: 0 }, pool)).toBe(false);
    expect(isGrounded({ value: 12.4, decimals: 1 }, pool)).toBe(false);
    expect(isGrounded({ value: 8000, decimals: 0 }, pool)).toBe(false); // rounding stops at two significant digits ("80" hundreds)
  });

  it('flags invented numbers, uncited sentences and unknown citations', () => {
    const tool = [{ ref: 'line:1', a1a3_kg_co2e: 2500, epd: { ref: 'epd:7' } }];
    expect(checkGrounding('The wall emits 2,500 kg CO2e [[line:1]]. Its EPD is [[epd:7]].', tool).ok).toBe(true);
    const bad = checkGrounding('The wall emits 2,600 kg CO2e [[line:1]]. That is 2,500 kg. See [[line:99]].', tool);
    expect(bad.ok).toBe(false);
    expect(bad.ungrounded).toEqual(['2,600']);
    expect(bad.uncited).toEqual(['That is 2,500 kg.']);
    expect(bad.unknownRefs).toEqual(['line:99']);
  });

  it('a citation after the full stop still belongs to its sentence', () => {
    expect(sentences('It is 2,500 kg. [[line:1]] Next one.')).toEqual(['It is 2,500 kg. [[line:1]]', 'Next one.']);
    expect(checkGrounding('It is 2,500 kg. [[line:1]]', [{ ref: 'line:1', v: 2500 }]).ok).toBe(true);
  });

  it('an answer without numbers passes (e.g. "not in the ledger")', () => {
    expect(checkGrounding('That value is not in the ledger.', []).ok).toBe(true);
  });
});

describe('assistant tools', () => {
  it('get_variant_summary returns ledger totals with citable refs', async () => {
    const { data } = fakeData();
    const tb = createToolbox(team1, data);
    const r = (await tb.execute({ name: 'get_variant_summary', args: {} })) as Record<string, any>;
    expect(r.totals_kg_co2e['A1-A3']).toBe(7500);
    expect(r.coverage).toMatchObject({ lines_total: 3, lines_counted: 2 });
    expect(r.hotspots[0]).toMatchObject({ ref: 'line:2', a1a3_kg_co2e: 5000, epd: { ref: 'epd:7' } });
    expect(r.excluded_examples[0]).toMatchObject({ ref: 'line:3', material: 'Brick' });
    expect(tb.citations().get('line:2')?.href).toBe('/projects/100/variants/10?tab=materials#line-2');
    expect(tb.citations().get('epd:7')?.href).toBe('https://example.org/epd/7');
  });

  it('get_line_items filters by text, element type and counted status', async () => {
    const tb = createToolbox(team1, fakeData().data);
    const walls = (await tb.execute({ name: 'get_line_items', args: { element_type: 'IfcWall' } })) as Record<string, any>;
    expect(walls.lines.map((l: { line_item_id: number }) => l.line_item_id)).toEqual([1, 3]);
    expect(walls.matching_a1a3_kg_co2e).toBe(2500);
    const excluded = (await tb.execute({ name: 'get_line_items', args: { included: false } })) as Record<string, any>;
    expect(excluded.lines).toHaveLength(1);
    expect(excluded.lines[0].exclusion_reason).toBe('not matched yet');
    const text = (await tb.execute({ name: 'get_line_items', args: { text: 'concrete slab' } })) as Record<string, any>;
    expect(text.lines.map((l: { line_item_id: number }) => l.line_item_id)).toEqual([2]);
  });

  it('get_ledger_entry explains the calculation and lists stored results', async () => {
    const tb = createToolbox(team1, fakeData().data);
    const r = (await tb.execute({ name: 'get_ledger_entry', args: { line_item_id: 1 } })) as Record<string, any>;
    expect(r.calculation).toMatchObject({ quantity: 10, unit: 'm3', conversion_factor: 1, declared_unit: '1 m3' });
    expect(r.calculation.stages.find((s: { stage: string }) => s.stage === 'A1-A3')).toEqual({ stage: 'A1-A3', gwp_per_declared_unit: 250, kg_co2e: 2500 });
    expect(r.stored_results).toHaveLength(2);
    expect(r.stored_results[0]).toMatchObject({ kg_co2e: 2500, method_version: 'a1-d/v1', current: true, epd: 'epd:7' });
  });

  it('free plan: only A1-A3 is returned', async () => {
    const tb = createToolbox({ ...team1, allStages: false }, fakeData().data);
    const ledger = (await tb.execute({ name: 'get_ledger_entry', args: { line_item_id: 1 } })) as Record<string, any>;
    expect(ledger.stored_results.map((r: { stage: string }) => r.stage)).toEqual(['A1-A3']);
    const epd = (await tb.execute({ name: 'get_epd', args: { epd_id: 7 } })) as Record<string, any>;
    expect(epd.gwp_total_per_declared_unit).toEqual({ 'A1-A3': 250 });
    const sum = (await tb.execute({ name: 'get_variant_summary', args: {} })) as Record<string, any>;
    expect(sum.totals_kg_co2e).not.toHaveProperty('D_separate');
  });

  it('get_epd returns the EPD data', async () => {
    const tb = createToolbox(team1, fakeData().data);
    const r = (await tb.execute({ name: 'get_epd', args: { epd_id: 7 } })) as Record<string, any>;
    expect(r).toMatchObject({ ref: 'epd:7', declared_unit: '1 m3', standard: 'EN 15804+A2', quality_flags: [] });
    expect(r.gwp_total_per_declared_unit).toEqual({ 'A1-A3': 250, A4: 5, D: -10 });
  });

  it('compare_variants gives totals and the difference', async () => {
    const tb = createToolbox(team1, fakeData().data);
    const r = (await tb.execute({ name: 'compare_variants', args: { variant_a: 10, variant_b: 11 } })) as Record<string, any>;
    expect(r.a.a1a3_kg_co2e).toBe(7500);
    expect(r.b.a1a3_kg_co2e).toBe(3000);
    expect(r.a1a3_difference_kg_co2e).toBe(-4500);
    expect(r.a1a3_difference_pct_of_a).toBe(-60);
  });

  it('rejects invalid arguments and unknown tools without throwing', async () => {
    const tb = createToolbox(team1, fakeData().data);
    expect(await tb.execute({ name: 'get_epd', args: { epd_id: 'x' } })).toHaveProperty('error');
    expect(await tb.execute({ name: 'drop_tables', args: {} })).toEqual({ error: 'Unknown tool drop_tables.' });
    expect(await tb.execute({ name: 'run_optimizer', args: { target_pct: 500 } })).toHaveProperty('error');
  });
});

describe('team scoping', () => {
  it('another team\'s variant, line item and private EPD are "not found"', async () => {
    const { data, calls } = fakeData();
    const tb = createToolbox(team1, data);
    expect(await tb.execute({ name: 'get_variant_summary', args: { variant_id: 20 } })).toEqual({ error: 'Variant 20 not found.' });
    expect(await tb.execute({ name: 'get_variant_summary', args: { variant_id: 999 } })).toEqual({ error: 'Variant 999 not found.' });
    expect(await tb.execute({ name: 'get_line_items', args: { variant_id: 20 } })).toEqual({ error: 'Variant 20 not found.' });
    expect(await tb.execute({ name: 'get_ledger_entry', args: { line_item_id: 5 } })).toEqual({ error: 'Line item 5 not found.' });
    expect(await tb.execute({ name: 'compare_variants', args: { variant_a: 10, variant_b: 20 } })).toEqual({ error: 'Variant 20 not found.' });
    expect(await tb.execute({ name: 'get_epd', args: { epd_id: 8 } })).toEqual({ error: 'EPD 8 not found.' });
    // The other team's data was never computed or read from the ledger.
    expect(calls).not.toContain('compute:20');
    expect(calls).not.toContain('ledger:5');
    // Errors are not tool results, so nothing from these calls can ground a number.
    expect(tb.results()).toHaveLength(0);
  });

  it('the other team sees its own private EPD', async () => {
    const tb = createToolbox({ teamId: 2, variantId: 20, allStages: true, optimizer: true }, fakeData().data);
    expect(await tb.execute({ name: 'get_epd', args: { epd_id: 8 } })).toMatchObject({ ref: 'epd:8' });
    expect(await tb.execute({ name: 'get_variant_summary', args: { variant_id: 10 } })).toEqual({ error: 'Variant 10 not found.' });
  });
});

describe('what-if', () => {
  it('run_optimizer proposes swaps for the current variant only and is gated by plan', async () => {
    const { data, calls } = fakeData();
    const free = createToolbox({ ...team1, optimizer: false }, data);
    expect(await free.execute({ name: 'run_optimizer', args: { target_pct: 20 } })).toHaveProperty('error');
    expect(calls.some((c) => c.startsWith('optimize'))).toBe(false);

    const tb = createToolbox(team1, data);
    const r = (await tb.execute({ name: 'run_optimizer', args: { target_pct: 20 } })) as Record<string, any>;
    expect(calls).toContain('optimize:10:1:20');
    expect(r.what_if).toMatch(/Nothing was saved/);
    expect(r.swaps[0]).toMatchObject({ lines: ['line:1', 'line:2'], saved_kg_co2e: 1500 });
    expect(tb.proposal()).toBe(proposal);
  });

  it('a what-if conversation never writes: the data source has no write path and the stored data is unchanged', async () => {
    const before = JSON.stringify(LINES);
    const { data, calls } = fakeData();
    const generate = scripted([
      { call: { name: 'run_optimizer', args: { target_pct: 20 } } },
      { text: 'Swapping the concrete saves 1,500 kg CO2e [[line:1]], which is 20% of the total [[variant:10]].' },
    ]);
    const res = await askAssistant({ ctx: team1, data, messages: [{ role: 'user', text: 'What if we cut 20%?' }], generate });
    expect(res.grounding.ok).toBe(true);
    expect(res.proposal?.swaps).toEqual([{ materialText: 'Concrete', lineItemIds: [1, 2], quarryProductId: 9, savedKg: 1500, alternative: 'Low-clinker concrete' }]);
    expect(JSON.stringify(LINES)).toBe(before);
    // Only reads happened; applying is a separate user action (POST /apply-swaps).
    expect(calls.every((c) => /^(variant|compute|ledger|optimize):/.test(c))).toBe(true);
    expect(Object.keys(data).sort()).toEqual(['compute', 'epd', 'ledger', 'lineItem', 'optimize', 'variant']);
  });
});

// ---------------------------------------------------------------------------
// Mocked LLM: scripted responses, no network.
// ---------------------------------------------------------------------------

type Step = { call: { name: string; args: Record<string, unknown> } } | { text: string };
function scripted(steps: Step[]) {
  const requests: Content[][] = [];
  const fn = vi.fn<GenerateFn>(async (params) => {
    requests.push(structuredClone(params.contents as Content[]));
    const s = steps.shift();
    if (!s) throw new Error('no more scripted steps');
    const parts = 'call' in s ? [{ functionCall: { id: `c${requests.length}`, ...s.call } }] : [{ text: s.text }];
    return { candidates: [{ content: { role: 'model', parts } }] };
  });
  return Object.assign(fn, { requests });
}

describe('assistant with a mocked LLM', () => {
  it('runs tools, sends results back, and returns a grounded answer with citation links', async () => {
    const generate = scripted([
      { call: { name: 'get_variant_summary', args: {} } },
      { text: 'The slab is the biggest source with 5,000 kg CO2e [[line:2]]. The variant total is 7.5 t [[variant:10]].' },
    ]);
    const res = await askAssistant({ ctx: team1, data: fakeData().data, messages: [{ role: 'user', text: 'What drives it?' }], generate });
    expect(res.grounding).toEqual({ ok: true, ungrounded: [], uncited: [], unknownRefs: [] });
    expect(res.corrected).toBe(false);
    expect(res.citations['line:2'].href).toBe('/projects/100/variants/10?tab=materials#line-2');
    expect(res.citations['variant:10'].href).toBe('/projects/100/variants/10');
    const second = generate.requests[1];
    const response = second[second.length - 1].parts![0].functionResponse!;
    expect(response).toMatchObject({ id: 'c1', name: 'get_variant_summary' });
    expect((response.response as Record<string, any>).totals_kg_co2e['A1-A3']).toBe(7500);
  });

  it('sends an ungrounded answer back once with the problems, and accepts the correction', async () => {
    const generate = scripted([
      { call: { name: 'get_line_items', args: { element_type: 'IfcWall' } } },
      { text: 'The wall is about 3,100 kg CO2e [[line:1]].' },
      { text: 'The concrete wall is 2,500 kg CO2e [[line:1]].' },
    ]);
    const res = await askAssistant({ ctx: team1, data: fakeData().data, messages: [{ role: 'user', text: 'Why is this wall so high?' }], generate });
    expect(res.corrected).toBe(true);
    expect(res.grounding.ok).toBe(true);
    expect(res.answer).toBe('The concrete wall is 2,500 kg CO2e [[line:1]].');
    const note = generate.requests[2].at(-1)!.parts![0].text!;
    expect(note).toContain('3,100');
  });

  it('returns a still-ungrounded answer flagged, never silently', async () => {
    const generate = scripted([
      { text: 'CLT slabs would emit about 1,200 kg CO2e.' },
      { text: 'CLT slabs would emit about 1,200 kg CO2e.' },
    ]);
    const res = await askAssistant({ ctx: team1, data: fakeData().data, messages: [{ role: 'user', text: 'What if CLT?' }], generate });
    expect(res.grounding.ok).toBe(false);
    expect(res.grounding.ungrounded).toEqual(['1,200']);
    expect(res.grounding.uncited).toHaveLength(1);
  });

  it('another team\'s data can never be cited: the tool error carries no numbers or refs', async () => {
    const leak = 'The other variant emits 24,750 kg CO2e [[variant:20]].';
    const generate = scripted([{ call: { name: 'get_variant_summary', args: { variant_id: 20 } } }, { text: leak }, { text: leak }]);
    const res = await askAssistant({ ctx: team1, data: fakeData().data, messages: [{ role: 'user', text: 'Show variant 20' }], generate });
    expect(res.grounding.ok).toBe(false);
    expect(res.grounding.ungrounded).toEqual(['24,750']);
    expect(res.grounding.unknownRefs).toEqual(['variant:20']);
    expect(res.citations).toEqual({});
  });
});

describe('runToolLoop', () => {
  it('forces a text answer after maxSteps rounds of tool calls', async () => {
    const generate = scripted([
      { call: { name: 'get_epd', args: { epd_id: 7 } } },
      { text: 'Done.' },
    ]);
    const execute = vi.fn(async () => ({ ok: true }));
    const r = await runToolLoop({ system: 's', contents: [{ role: 'user', parts: [{ text: 'q' }] }], tools: [], execute, maxSteps: 1, generate });
    expect(r.text).toBe('Done.');
    expect(execute).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[1][0].config?.toolConfig?.functionCallingConfig?.mode).toBe('NONE');
  });
});
