import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { computeLine, computeVariant, type EngineEpd, type EngineLine } from '@/lib/calc/engine';
import { parseBoq } from '@/lib/import/boq';
import { parseIfc } from '@/lib/import/ifc';
import {
  buildUpLayers,
  buildUpText,
  ifcElementLayers,
  ifcLayersForLines,
  looksLikeBuildUp,
  parseThicknessM,
  thicknessesIn,
} from '@/lib/layers/layers';
import { proposeSplit, splitLayersTool } from '@/lib/layers/split';
import { buildReceiptPayload, receiptEnvelopeSchema } from '@/lib/receipt/receipt';
import { verifyReceipt, type EpdLookup } from '@/lib/receipt/verify';
import { signPayload } from '@/lib/receipt/canonical';

// The LLM is never called for real in tests.
vi.mock('@/lib/ai/llm', () => ({ callTool: vi.fn(async () => { throw new Error('live LLM call in a test'); }) }));

const ROW = 'AB 20 cm + EPS 15 cm + omet 2 cm';
const PROPOSAL = [
  { material_text: 'armirani beton', thickness_text: '20 cm' },
  { material_text: 'toplotna izolacija EPS', thickness_text: '15 cm' },
  { material_text: 'omet', thickness_text: '2 cm' },
];
/** Stand-in for callTool: answers split_layers with a fixed proposal and records the call. */
const mockSplit = (layers = PROPOSAL) => vi.fn(async (opts: { tool: { name: string } }) => {
  expect(opts.tool.name).toBe('split_layers');
  return { layers } as never;
});

function boqWithRow(rows: unknown[][]) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Opis', 'Količina', 'Enota'], ...rows]), 'Popis');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

describe('thickness parsing', () => {
  it('reads cm, mm and m with comma or point decimals', () => {
    expect(thicknessesIn(ROW)).toEqual([0.2, 0.15, 0.02]);
    expect(parseThicknessM('150 mm')).toBe(0.15);
    expect(parseThicknessM('2,5cm')).toBe(0.025);
    expect(parseThicknessM('0.02 m')).toBe(0.02);
    expect(parseThicknessM('20')).toBeNull();
    expect(parseThicknessM('20 cm + 3 cm')).toBeNull();
  });
  it('does not read areas, volumes or strength classes as thicknesses', () => {
    expect(thicknessesIn('Armirani beton C25/30, 12 m2, 3 m3')).toEqual([]);
    expect(looksLikeBuildUp('Armirani beton C25/30')).toBe(false);
    expect(looksLikeBuildUp(ROW)).toBe(true);
  });
});

describe('Excel build-up row → layers', () => {
  it('a build-up row in m² gives layer volumes = area × thickness', async () => {
    const boq = await parseBoq(boqWithRow([[ROW, 50, 'm2']]));
    const line = boq.items[0];
    expect(line).toMatchObject({ materialText: ROW, quantity: 50, unit: 'm2' });
    expect(looksLikeBuildUp(buildUpText(line))).toBe(true);

    const call = mockSplit();
    const res = await proposeSplit(line, call as never);
    expect(call).toHaveBeenCalledTimes(1);
    if (!res.ok) throw new Error(res.reason);
    expect(res.layers.map((l) => [l.layerIndex, l.materialText, l.thicknessM, l.quantity, l.unit, l.source])).toEqual([
      [1, 'armirani beton', 0.2, 10, 'm3', 'excel'],
      [2, 'toplotna izolacija EPS', 0.15, 7.5, 'm3', 'excel'],
      [3, 'omet', 0.02, 1, 'm3', 'excel'],
    ]);
  });

  it('a build-up row in m³ is split in proportion to thickness and sums back exactly', () => {
    const res = buildUpLayers({ quantity: 37.1, unit: 'm3' }, ROW, PROPOSAL);
    if (!res.ok) throw new Error(res.reason);
    const q = res.layers.map((l) => l.quantity);
    expect(q.reduce((a, b) => a + b, 0)).toBe(37.1);
    expect(q[0]).toBeCloseTo((37.1 * 0.2) / 0.37, 12);
    expect(q[1]).toBeCloseTo((37.1 * 0.15) / 0.37, 12);
    expect(q[2]).toBeCloseTo((37.1 * 0.02) / 0.37, 12);
  });

  it('rejects thicknesses the model invented or reused', () => {
    expect(buildUpLayers({ quantity: 50, unit: 'm2' }, ROW, [PROPOSAL[0], { material_text: 'EPS', thickness_text: '16 cm' }])).toEqual({
      ok: false,
      reason: 'thickness "16 cm" is not written in the row',
    });
    expect(buildUpLayers({ quantity: 50, unit: 'm2' }, ROW, [PROPOSAL[0], { ...PROPOSAL[1], thickness_text: '20 cm' }]).ok).toBe(false);
    expect(buildUpLayers({ quantity: 50, unit: 'm2' }, ROW, [PROPOSAL[0], { ...PROPOSAL[1], thickness_text: 'thick' }]).ok).toBe(false);
  });

  it('refuses units that cannot be split by thickness, and single-layer proposals', () => {
    expect(buildUpLayers({ quantity: 50, unit: 'kg' }, ROW, PROPOSAL).ok).toBe(false);
    expect(buildUpLayers({ quantity: 50, unit: 'm2' }, ROW, [PROPOSAL[0]]).ok).toBe(false);
  });

  it('warns when the layers do not add up to the row thickness', () => {
    const res = buildUpLayers({ quantity: 50, unit: 'm2', thicknessM: 0.4 }, ROW, PROPOSAL);
    expect(res.ok && res.warnings).toEqual(['layer thicknesses add up to 0.37 m, the row states 0.4 m']);
  });

  it('an empty proposal is not a split', async () => {
    const res = await proposeSplit({ materialText: ROW, description: ROW, quantity: 50, unit: 'm2', thicknessM: null }, mockSplit([]) as never);
    expect(res.ok).toBe(false);
  });

  it('split_layers is a forced tool that only returns text', () => {
    expect(splitLayersTool.inputSchema.required).toEqual(['layers']);
    expect(splitLayersTool.schema.safeParse({ layers: [{ material_text: 'AB', thickness_text: '20 cm' }] }).success).toBe(true);
    expect(splitLayersTool.schema.safeParse({ layers: [{ material_text: 'AB', thickness_m: 0.2 }] }).success).toBe(false);
  });
});

describe('layered IFC wall → layers (IfcMaterialLayerSetUsage)', () => {
  const WALL = '1j8BkGXHXPTBB7PIrRb7Cg'; // SN1-1 in Stavba M – B opeka: omet 1.5 cm + opeka 17 cm + omet 1.5 cm

  it('reads the layer set and gives quantity = element area × layer thickness', async () => {
    const parsed = await parseIfc(readFileSync('data/hackathon/Stavba_M_B_opeka.ifc'));
    const wall = parsed.elements.find((e) => e.globalId === WALL)!;
    expect(wall.ifcType).toBe('IfcWall');
    expect(wall.areaM2).toBe(25.21);
    expect(wall.materialLayers).toEqual([
      { materialName: 'Apneno-cementni omet', thicknessM: 0.015, thermalConductivity: null },
      { materialName: 'Opečni modularni blok', thicknessM: 0.17, thermalConductivity: null },
      { materialName: 'Apneno-cementni omet', thicknessM: 0.015, thermalConductivity: null },
    ]);
    // The hackathon models state no thermal properties (#59): nothing is invented.
    expect(wall.thermalTransmittance).toBeNull();
    const res = ifcElementLayers(wall);
    if (!res.ok) throw new Error(res.reason);
    expect(res.layers.map((l) => [l.layerIndex, l.materialText, l.quantity, l.unit, l.source, l.ifcElementGlobalId])).toEqual([
      [1, 'Apneno-cementni omet', 25.21 * 0.015, 'm3', 'ifc', WALL],
      [2, 'Opečni modularni blok', 25.21 * 0.17, 'm3', 'ifc', WALL],
      [3, 'Apneno-cementni omet', 25.21 * 0.015, 'm3', 'ifc', WALL],
    ]);

    // The hackathon BOQ lists the same wall per layer: the IFC layer quantities agree with it.
    const boq = await parseBoq(readFileSync('data/hackathon/popis_Stavba_M_B_opeka.xlsx'));
    const boqLayers = boq.items.filter((i) => i.ifcGlobalId === WALL);
    expect(boqLayers.map((i) => i.materialText)).toEqual(res.layers.map((l) => l.materialText));
    boqLayers.forEach((i, k) => expect(res.layers[k].quantity).toBeCloseTo(i.quantity, 4));
  });

  it('every layered wall and slab in the hackathon models has layers that add up to its volume', async () => {
    const parsed = await parseIfc(readFileSync('data/hackathon/Stavba_M_A_beton.ifc'));
    const layered = parsed.elements.filter((e) => e.materialLayers.length >= 2);
    expect(layered.length).toBeGreaterThan(10);
    for (const el of layered) {
      const res = ifcElementLayers(el);
      if (!res.ok) throw new Error(`${el.globalId}: ${res.reason}`);
      expect(res.layers.reduce((a, l) => a + l.quantity, 0)).toBeCloseTo(el.volumeM3!, 6);
    }
  });

  it('attaches IFC layers only to a line that stands for the whole element', async () => {
    const parsed = await parseIfc(readFileSync('data/hackathon/Stavba_M_B_opeka.ifc'));
    const boq = await parseBoq(readFileSync('data/hackathon/popis_Stavba_M_B_opeka.xlsx'));
    // The hackathon BOQ is already one row per layer: nothing is attached, nothing counted twice.
    const perLayer = boq.items.map((it, i) => ({ id: i + 1, ifcGlobalId: it.ifcGlobalId }));
    expect(ifcLayersForLines(perLayer, parsed.elements).size).toBe(0);
    // One row for the whole wall: it gets the wall's three layers.
    const whole = ifcLayersForLines([{ id: 7, ifcGlobalId: WALL }, { id: 8, ifcGlobalId: null }], parsed.elements);
    expect([...whole.keys()]).toEqual([7]);
    expect(whole.get(7)!.map((l) => l.materialText)).toEqual(['Apneno-cementni omet', 'Opečni modularni blok', 'Apneno-cementni omet']);
  });

  it('skips elements without area, without a layer set, or of other types', () => {
    const base = { globalId: 'g', ifcType: 'IfcWall', areaM2: 10, materialLayers: [{ materialName: 'a', thicknessM: 0.1 }, { materialName: 'b', thicknessM: 0.2 }] };
    expect(ifcElementLayers(base).ok).toBe(true);
    expect(ifcElementLayers({ ...base, areaM2: null }).ok).toBe(false);
    expect(ifcElementLayers({ ...base, materialLayers: base.materialLayers.slice(0, 1) }).ok).toBe(false);
    expect(ifcElementLayers({ ...base, ifcType: 'IfcBeam' }).ok).toBe(false);
  });
});

describe('engine: a line with layers', () => {
  const epd = (id: string, declaredUnit: string, a1a3: number, extra: Partial<EngineEpd> = {}): EngineEpd => ({
    source: 'test', externalId: id, productName: id, declaredUnit, declaredUnitAmount: 1, densityKgM3: null, stages: { 'A1-A3': a1a3, C4: 1 }, ...extra,
  });
  const concrete = epd('concrete', 'm3', 241);
  const eps = epd('eps', 'kg', 3.3, { densityKgM3: 20 });
  const plaster = epd('plaster', 'm3', 300, { stages: { 'A1-A3': 300 } });
  const ok = (e: EngineEpd) => ({ status: 'confirmed' as const, confidence: 1, epd: e });

  const layered = (third = ok(plaster) as EngineLine['match']): EngineLine => {
    const res = buildUpLayers({ quantity: 50, unit: 'm2' }, ROW, PROPOSAL);
    if (!res.ok) throw new Error(res.reason);
    const matchesByLayer = [ok(concrete), ok(eps), third];
    return {
      lineItemId: 1, rowIndex: 1, description: ROW, materialText: ROW, quantity: 50, unit: 'm2', match: null,
      layers: res.layers.map((l, i) => ({ layerId: 100 + i, layerIndex: l.layerIndex, materialText: l.materialText, quantity: l.quantity, unit: l.unit, thicknessM: l.thicknessM, match: matchesByLayer[i] })),
    };
  };

  it('calculates every layer on its own and the line total is the sum of its layers', () => {
    const r = computeLine(layered());
    expect(r.included).toBe(true);
    expect(r.layers!.map((l) => l.a1a3)).toEqual([10 * 241, 7.5 * 20 * 3.3, 1 * 300]);
    expect(r.a1a3).toBe(10 * 241 + 7.5 * 20 * 3.3 + 1 * 300);
    expect(r.stages.find((s) => s.stage === 'A1-A3')!.kgCo2e).toBe(r.a1a3);
    // C4 is declared by two layers only: summed, but not "declared by every layer"
    expect(r.stages.find((s) => s.stage === 'C4')!.kgCo2e).toBe(10 + 7.5 * 20);
    expect(r.declaredStages).toEqual(['A1-A3']);
    expect(r.effectiveStatus).toBe('confirmed');

    const v = computeVariant([layered()]);
    expect(v.totals['A1-A3']).toBe(r.a1a3);
  });

  it('each layer equals the same quantity calculated as a line of its own', () => {
    const line = layered();
    const r = computeLine(line);
    line.layers!.forEach((l, i) => {
      const alone = computeLine({ lineItemId: 1, rowIndex: 1, description: ROW, materialText: l.materialText, quantity: l.quantity, unit: l.unit, thicknessM: l.thicknessM, match: l.match });
      expect(r.layers![i].a1a3).toBe(alone.a1a3);
      expect(r.layers![i].conversion).toEqual(alone.conversion);
    });
  });

  it('is excluded while any layer is unmatched or needs review', () => {
    const unmatched = computeLine(layered(null));
    expect(unmatched.included).toBe(false);
    expect(unmatched.exclusionReason).toBe('layer 3 (omet): not matched yet');
    expect(computeVariant([layered(null)]).totals['A1-A3']).toBe(0);

    const review = computeLine(layered({ status: 'needs_review', confidence: 0.5, epd: plaster }));
    expect(review.included).toBe(false);
    expect(review.effectiveStatus).toBe('needs_review');
    expect(review.exclusionReason).toMatch(/^layer 3 \(omet\): match needs review/);
  });

  it('lines without layers are calculated exactly as before', () => {
    const plain: EngineLine = { lineItemId: 2, rowIndex: 2, description: 'x', materialText: 'beton', quantity: 3, unit: 'm3', match: ok(concrete) };
    expect(computeLine(plain)).toEqual(computeLine({ ...plain, layers: [] }));
    expect(computeLine(plain)).not.toHaveProperty('layers');
  });

  it('a receipt lists one line per layer and verifies', async () => {
    const result = computeVariant([layered()]);
    const payload = buildReceiptPayload(result, {
      generatedAt: '2026-11-13T12:00:00.000Z',
      signed: true,
      project: { name: 'p', gfaM2: null },
      variant: { name: 'v', boqFilename: 'b.xlsx', ifcFilename: null },
      lineExtras: new Map(),
    });
    expect(payload.lines.map((l) => [l.line_item.quantity, l.layer?.index, l.layer?.quantity])).toEqual([
      [50, 1, 10],
      [50, 2, 7.5],
      [50, 3, 1],
    ]);
    const SECRET = 'test-secret-0123456789abcdef0123456789abcdef';
    const { sha256, hmac } = signPayload(payload, SECRET);
    const env = receiptEnvelopeSchema.parse(JSON.parse(JSON.stringify({ receipt_id: 1, payload, sha256, hmac })));
    const byId = Object.fromEntries([concrete, eps, plaster].map((e) => [e.externalId, e]));
    const lookup: EpdLookup = async (_s, id) => [{ stages: byId[id].stages, validUntil: null, origin: 'cache' }];
    const report = await verifyReceipt(env, { secret: SECRET, lookupEpd: lookup, now: new Date('2026-11-13T12:00:00Z') });
    expect(report.checks.filter((c) => c.status === 'fail')).toEqual([]);
    expect(report.summary.totalA1A3).toBe(result.totals['A1-A3']);
  });
});
