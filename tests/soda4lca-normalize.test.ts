import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  normalizeSoda4lcaProcess,
  soda4lcaSearchSchema,
  summarizeSoda4lcaCandidate,
} from '@/lib/epd/soda4lca-normalize';

const fixture = (name: string) => JSON.parse(readFileSync(`data/fixtures/soda4lca/${name}.json`, 'utf8'));

const CONCRETE_UK = '43b57b61-b007-423e-4aac-08dbd56cc074';
const CONCRETE_HU = '91943d42-0064-4bc7-7347-08de6878b7e9';
const STEEL_MESH = 'f5c3ffa5-4589-4e79-0f04-08dbf049e6f6';
const FLOW = { [CONCRETE_UK]: 'abdc4de7-3688-43e9-ed98-08dc3cdd4cc0', [CONCRETE_HU]: 'b76fed91-091e-4ea8-8e03-566375edaa3a', [STEEL_MESH]: '6cb92036-74d4-48a2-d6d2-08dc9affaf06' };
const BASE = 'https://data.environdec.com/resource';

const bundle = (uuid: keyof typeof FLOW) => ({ process: fixture(`process_${uuid}`), flow: fixture(`flow_${FLOW[uuid]}`), baseUrl: BASE });

describe('soda4LCA search fixtures', () => {
  it.each(['ready_mix_concrete', 'reinforcing_steel'])('%s parses', (f) => {
    const r = soda4lcaSearchSchema.parse(fixture(`search_processes_${f}`));
    expect(r.data.length).toBeGreaterThan(0);
    expect(r.data[0].uuid).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.data[0].version).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe('normalizeSoda4lcaProcess', () => {
  it('UK sector concrete: m3, all declared modules, ND modules left out', () => {
    const n = normalizeSoda4lcaProcess(bundle(CONCRETE_UK))!;
    expect(n.epd).toMatchObject({
      source: 'soda4lca',
      externalId: `${CONCRETE_UK}:07.01.007`,
      productName: 'C28/35 CEM I ready-mixed concrete UK sector EPD',
      manufacturer: 'Mineral Products Association',
      category: 'Construction products, Infrastructure & buildings',
      declaredUnit: 'm3',
      declaredUnitAmount: 1,
      densityKgM3: null,
      validUntil: '2029-12-31',
      documentCode: 'EPD-IES-0011233:002 (S-P-11233)',
      pdfPage: null,
    });
    expect(n.stages).toEqual({ 'A1-A3': 272, A4: 3.84, A5: 4.89, B1: -14.8, C1: 13, C2: 0.621, C3: -21.8, C4: 0, D: -17.7 });
    expect(n.epd.sourceUrl).toBe(`https://data.environdec.com/datasetdetail/process.xhtml?uuid=${CONCRETE_UK}&version=07.01.007`);
    expect(n.epd.qualityFlags).toEqual([]);
    expect(n.epd.rawJson).toMatchObject({ gwp_method_name: 'Global Warming Potential - total (GWP-total)', gwp_unit: 'kg CO2 eq.', location: 'GB' });
  });

  it('HU concrete: GWP-total found by name (different method UUID), density from mass/volume flow properties', () => {
    const n = normalizeSoda4lcaProcess(bundle(CONCRETE_HU))!;
    expect(n.epd).toMatchObject({ declaredUnit: 'm3', declaredUnitAmount: 1, densityKgM3: 2283, validUntil: '2031-12-31', manufacturer: 'Duna-Dráva Cement Ltd.' });
    expect(n.stages['A1-A3']).toBe(152.913089760397);
    expect(n.stages.A4).toBe(3.07030970944679);
    expect(n.stages.A5).toBeUndefined();
    expect(n.stages.B1).toBeUndefined();
    expect(n.stages.D).toBe(-4.49868486343624);
  });

  it('steel mesh: declared per 1000 kg via the flow property value, average dataset flagged', () => {
    const n = normalizeSoda4lcaProcess(bundle(STEEL_MESH))!;
    expect(n.epd).toMatchObject({ declaredUnit: 'kg', declaredUnitAmount: 1000, densityKgM3: null });
    expect(n.stages).toEqual({ 'A1-A3': 451, A4: 41.1, A5: 0.0206, C1: 58.5, C2: 8.72, C3: 0.0301, C4: 0.259, D: 3.83 });
    expect(n.epd.qualityFlags).toContain('link_average');
    expect(n.epd.qualityFlags).not.toContain('gwp_implausible');
    expect(n.notes.some((x) => x.includes('flow property value 1000'))).toBe(true);
  });

  it('is deterministic', () => {
    expect(normalizeSoda4lcaProcess(bundle(CONCRETE_HU))).toEqual(normalizeSoda4lcaProcess(bundle(CONCRETE_HU)));
  });

  it('without the reference flow the unit is unknown and flagged, not guessed', () => {
    const n = normalizeSoda4lcaProcess({ ...bundle(CONCRETE_UK), flow: null })!;
    expect(n.epd.declaredUnit).toBe('unknown');
    expect(n.epd.qualityFlags).toContain('declared_unit_unsupported');
    expect(n.stages['A1-A3']).toBe(272);
  });

  it('returns null when no GWP indicator is present', () => {
    const b = bundle(CONCRETE_UK);
    const process = { ...b.process, LCIAResults: { LCIAResult: b.process.LCIAResults.LCIAResult.filter((r: { referenceToLCIAMethodDataSet: { shortDescription: { value: string }[] } }) => !/GWP/.test(r.referenceToLCIAMethodDataSet.shortDescription[0].value)) } };
    expect(normalizeSoda4lcaProcess({ ...b, process })).toBeNull();
  });

  it('flags a per-kg declared unit whose A1-A3 is only plausible per tonne', () => {
    const b = bundle(STEEL_MESH);
    const flow = structuredClone(b.flow);
    flow.flowProperties.flowProperty[0].meanValue = 1;
    expect(normalizeSoda4lcaProcess({ ...b, flow })!.epd.qualityFlags).toContain('gwp_implausible');
  });

  it('summarizes candidates for the matching prompt', () => {
    const n = normalizeSoda4lcaProcess(bundle(STEEL_MESH))!;
    expect(summarizeSoda4lcaCandidate(n)).toMatchObject({
      id: `soda4lca:${STEEL_MESH}:07.01.006`,
      declared_unit: '1000 kg',
      a1a3_gwp: 451,
      valid_until: '2029-12-31',
    });
  });
});

describe('soda4LCA client (fetch stubbed, no network)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('fetches process + reference flow from SODA4LCA_BASE_URL and sends no identifying headers', async () => {
    vi.stubEnv('SODA4LCA_BASE_URL', `${BASE}/`);
    const calls: { url: string; headers: Record<string, string> }[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
      const u = new URL(url);
      const [, kind, id] = u.pathname.match(/\/resource\/(processes|flows)\/([^/]+)$/) ?? [];
      const body = kind === 'processes' ? fixture(`process_${id}`) : kind === 'flows' ? fixture(`flow_${id}`) : null;
      return new Response(JSON.stringify(body), { status: body ? 200 : 404 });
    });
    const { fetchSoda4lcaEpd } = await import('@/lib/epd/soda4lca');
    const n = (await fetchSoda4lcaEpd(CONCRETE_HU, '07.01.002'))!;
    expect(n.epd.densityKgM3).toBe(2283);
    expect(calls.map((c) => c.url)).toEqual([
      `${BASE}/processes/${CONCRETE_HU}?format=json&version=07.01.002`,
      `${BASE}/flows/${FLOW[CONCRETE_HU]}?format=json`,
    ]);
    for (const c of calls) expect(Object.keys(c.headers)).toEqual(['Accept']);
  });
});

describe('EPD data model (#4) on the real soda4LCA fixtures', () => {
  it.each([
    [CONCRETE_UK, { epdNumber: 'EPD-IES-0011233:002 (S-P-11233)', referenceYear: 2024, publicationDate: '2024-03-27', specificity: 'specific' }],
    [CONCRETE_HU, { epdNumber: 'EPD-IES-0028617:001', referenceYear: 2026, publicationDate: '2026-02-12', specificity: 'specific' }],
    [STEEL_MESH, { epdNumber: 'EPD-IES-0011654:002 (S-P-11654)', referenceYear: 2024, publicationDate: '2024-07-05', specificity: 'average' }],
  ] as const)('%s: scheme, standard, number, year, date, specificity', (uuid, expected) => {
    const n = normalizeSoda4lcaProcess(bundle(uuid))!;
    expect(n.epd).toMatchObject({ scheme: 'The International EPD System', standard: 'EN 15804+A2', ...expected });
  });

  it('reads the GWP split per stage, with the GWP-total stages unchanged', () => {
    const n = normalizeSoda4lcaProcess(bundle(CONCRETE_UK))!;
    expect(n.gwpSplit['A1-A3']).toEqual({ fossil: 272, biogenic: 0.101, luluc: 0.0383 });
    expect(n.gwpSplit.D).toEqual({ fossil: -17.6, biogenic: -0.0539, luluc: -0.0244 });
    expect(Object.keys(n.gwpSplit).every((s) => s in n.stages)).toBe(true);
    const steel = normalizeSoda4lcaProcess(bundle(STEEL_MESH))!;
    expect(steel.gwpSplit['A1-A3']).toEqual({ fossil: 443, biogenic: 6.27, luluc: 1.38 });
  });

  it('data-quality warnings: the average steel dataset is generic, expired after 2029', () => {
    const steel = normalizeSoda4lcaProcess(bundle(STEEL_MESH))!;
    expect(summarizeSoda4lcaCandidate(steel, undefined, '2026-11-13').data_quality).toEqual(['generic']);
    expect(summarizeSoda4lcaCandidate(steel, undefined, '2030-01-01').data_quality).toEqual(['expired', 'generic']);
    expect(summarizeSoda4lcaCandidate(normalizeSoda4lcaProcess(bundle(CONCRETE_HU))!, undefined, '2026-11-13').data_quality).toEqual([]);
  });
});
