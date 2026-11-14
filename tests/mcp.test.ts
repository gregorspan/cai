import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { computeVariant, type EngineEpd, type EngineLine } from '@/lib/calc/engine';
import type { AssistantData } from '@/lib/assistant/tools';
import { createCaiMcpServer, type McpAuth, type McpDeps } from '@/lib/mcp/server';
import { bearerToken, generateToken, hashToken } from '@/lib/mcp/tokens';

// Two teams: team 1 owns project 100 (variants 10, 11), team 2 owns project 200 (variant 20).
const concrete: EngineEpd = {
  id: 7, source: 'quarry', externalId: '1:a', productName: 'Concrete C25/30', declaredUnit: 'm3', declaredUnitAmount: 1,
  densityKgM3: 2400, sourceUrl: 'https://example.org/epd/7', stages: { 'A1-A3': 250, A4: 5, D: -10 },
};
const line = (lineItemId: number, materialText: string, elementType: string, quantity: number): EngineLine => ({
  lineItemId, rowIndex: lineItemId, description: materialText, materialText, elementType, quantity, unit: 'm3',
  match: { status: 'confirmed', confidence: 1, epd: concrete },
});
const LINES: Record<number, EngineLine[]> = { 10: [line(1, 'Concrete', 'IfcWall', 10)], 11: [line(2, 'Concrete', 'IfcSlab', 4)], 20: [line(3, 'Concrete', 'IfcSlab', 99)] };
const VARIANTS = {
  10: { id: 10, teamId: 1, projectId: 100, projectName: 'House', name: 'Concrete', status: 'ready', gfaM2: null },
  11: { id: 11, teamId: 1, projectId: 100, projectName: 'House', name: 'Timber', status: 'ready', gfaM2: null },
  20: { id: 20, teamId: 2, projectId: 200, projectName: 'Other', name: 'Secret', status: 'ready', gfaM2: null },
} as Record<number, NonNullable<Awaited<ReturnType<AssistantData['variant']>>>>;

const optimizeCalls: string[] = [];
const assistant: AssistantData = {
  variant: async (id) => VARIANTS[id] ?? null,
  compute: async (id) => ({ result: computeVariant(LINES[id] ?? []), versionId: id * 10, versionNumber: 1 }),
  lineItem: async () => null,
  ledger: async () => [],
  epd: async () => null,
  optimize: async (variantId, teamId, targetPct) => {
    optimizeCalls.push(`${variantId}:${teamId}:${targetPct}`);
    return { totalKg: 2500, targetPct, swaps: [], otherOptions: [], savedKg: 0, achievedPct: 0, targetReached: false, errors: [] };
  },
};
const deps: McpDeps = {
  assistant,
  baseUrl: 'https://cai.example/',
  listProjects: async (teamId) => (teamId === 1 ? [{ id: 100, name: 'House', buildingType: null, gfaM2: 120, createdAt: new Date('2026-11-01T00:00:00Z'), variants: 2 }] : []),
  listVariants: async (teamId, projectId) =>
    teamId === 1 && projectId === 100
      ? { project: { id: 100, name: 'House' }, variants: [10, 11].map((id) => ({ id, name: VARIANTS[id].name, status: 'ready', createdAt: new Date('2026-11-01T00:00:00Z') })) }
      : null,
};

async function connect(auth: Partial<McpAuth> = {}) {
  const server = createCaiMcpServer({ userId: 1, teamId: 1, allStages: true, optimizer: true, ...auth }, deps);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content as { type: string; text: string }[])[0].text;
    return { isError: !!r.isError, body: JSON.parse(text) };
  };
  return { client, call };
}

describe('MCP server', () => {
  it('lists read-only tools', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ['compare_variants', 'get_epd', 'get_ledger_entry', 'get_line_items', 'get_variant_summary', 'list_projects', 'list_variants', 'run_optimizer'].sort()
    );
    expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  });

  it('lists projects and variants of the caller\'s team with app links', async () => {
    const { call } = await connect();
    expect((await call('list_projects')).body.projects).toEqual([expect.objectContaining({ project_id: 100, name: 'House', variants: 2 })]);
    const v = await call('list_variants', { project_id: 100 });
    expect(v.body.variants[0]).toMatchObject({ variant_id: 10, url: 'https://cai.example/projects/100/variants/10' });
  });

  it('answers another team\'s project and variant as not found', async () => {
    const { call } = await connect();
    expect(await call('list_variants', { project_id: 200 })).toMatchObject({ isError: true, body: { error: 'Project 200 not found.' } });
    expect(await call('get_variant_summary', { variant_id: 20 })).toMatchObject({ isError: true, body: { error: 'Variant 20 not found.' } });
    expect(await call('compare_variants', { variant_a: 10, variant_b: 20 })).toMatchObject({ isError: true });
  });

  it('returns ledger totals through the assistant toolbox', async () => {
    const { call } = await connect();
    const r = await call('get_variant_summary', { variant_id: 10 });
    expect(r.isError).toBe(false);
    expect(r.body.totals_kg_co2e['A1-A3']).toBe(2500);
    const c = await call('compare_variants', { variant_a: 10, variant_b: 11 });
    expect(c.isError).toBe(false);
  });

  it('rejects invalid arguments', async () => {
    const { client } = await connect();
    const r = await client.callTool({ name: 'get_variant_summary', arguments: { variant_id: -1 } });
    expect(r.isError).toBe(true);
  });

  it('runs the optimizer on the given variant only on Studio', async () => {
    optimizeCalls.length = 0;
    const studio = await connect();
    expect((await studio.call('run_optimizer', { variant_id: 11, target_pct: 20 })).isError).toBe(false);
    expect(optimizeCalls).toEqual(['11:1:20']);
    const free = await connect({ optimizer: false });
    expect((await free.call('run_optimizer', { variant_id: 11, target_pct: 20 })).body.error).toMatch(/Studio/);
    expect(optimizeCalls).toHaveLength(1);
  });
});

describe('API tokens', () => {
  it('generates distinct prefixed tokens and stores only a hash', () => {
    const a = generateToken();
    const b = generateToken();
    expect(a.token).toMatch(/^cai_[A-Za-z0-9_-]{43}$/);
    expect(a.token).not.toBe(b.token);
    expect(a.hash).toBe(hashToken(a.token));
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.token.startsWith(a.prefix)).toBe(true);
  });

  it('reads the bearer header', () => {
    expect(bearerToken('Bearer cai_abc')).toBe('cai_abc');
    expect(bearerToken('bearer cai_abc ')).toBe('cai_abc');
    expect(bearerToken('Bearer other')).toBeNull();
    expect(bearerToken('Basic cai_abc')).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });
});
