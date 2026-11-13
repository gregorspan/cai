import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { computeVariant } from '@/lib/calc/engine';
import { buildReport } from '@/lib/report/model';

/**
 * The report route (#12): team-scoped, Studio only. The database, session and data loading are
 * replaced by stubs; the plan gate, the format check and both renderers are the real code.
 */
const state = vi.hoisted(() => ({
  teamId: 1 as number | null,
  /** variant ids owned by team 1 */
  owned: new Set([10]),
  plan: 'studio' as 'free' | 'studio',
  status: 'ready',
  loads: 0,
}));

vi.mock('@/lib/db/drizzle', () => ({ db: {}, client: {} }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('@/lib/auth/team', async (orig) => {
  const actual = await orig<typeof import('@/lib/auth/team')>();
  return {
    ...actual,
    requireTeam: async () => {
      if (state.teamId === null) throw new actual.HttpError(401, 'Sign in first');
      return { user: { id: 1 }, teamId: state.teamId };
    },
    requireVariant: async (teamId: number, variantId: number) => {
      if (teamId !== 1 || !state.owned.has(variantId)) throw new actual.HttpError(404, 'Variant not found');
      return {
        variant: { id: variantId, name: 'A_beton', status: state.status, boqFilename: 'popis.xlsx', ifcFilename: null },
        project: { id: 5, name: 'Stavba M', buildingType: null, gfaM2: 100 },
      };
    },
  };
});
vi.mock('@/lib/entitlements', async (orig) => {
  const actual = await orig<typeof import('@/lib/entitlements')>();
  return { ...actual, getEntitlements: async () => (state.plan === 'studio' ? actual.STUDIO : actual.FREE) };
});
vi.mock('@/lib/report/service', async (orig) => {
  const actual = await orig<typeof import('@/lib/report/service')>();
  return {
    ...actual,
    loadReportModel: async () => {
      state.loads++;
      const result = computeVariant(
        [{
          lineItemId: 1,
          rowIndex: 1,
          description: 'slab',
          materialText: 'Beton',
          elementType: 'IfcSlab',
          quantity: 10,
          unit: 'm3',
          match: { status: 'confirmed', confidence: 1, epd: { id: 1, source: 'quarry', externalId: 'b:1', productName: 'Beton', declaredUnit: 'm3', declaredUnitAmount: 1, densityKgM3: 2400, stages: { 'A1-A3': 250, C3: 4, D: -10 } } },
        }],
        { gfaM2: 100 }
      );
      return buildReport({
        generatedAt: '2026-11-13T10:00:00.000Z',
        project: { name: 'Stavba M', buildingType: null, gfaM2: 100 },
        variant: { name: 'A_beton', boqFilename: 'popis.xlsx', ifcFilename: null, modelVersion: 1 },
        result,
        storeys: null,
        uncertainty: null,
        receipt: { id: 3, sha256: 'b'.repeat(64), signed: true, generatedAt: '2026-11-13T10:00:00.000Z' },
      });
    },
  };
});

const { GET } = await import('@/app/api/variants/[id]/report/route');
const call = (id: string | number, format?: string) =>
  GET(new Request(`http://localhost/api/variants/${id}/report${format ? `?format=${format}` : ''}`), { params: Promise.resolve({ id: String(id) }) });

beforeEach(() => {
  state.teamId = 1;
  state.plan = 'studio';
  state.status = 'ready';
  state.loads = 0;
});

describe('GET /api/variants/[id]/report', () => {
  it('returns a PDF on the Studio plan', async () => {
    const res = await call(10);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="carbon-report_stavba-m_a-beton.pdf"');
    const buf = Buffer.from(await res.arrayBuffer());
    expect(buf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });

  it('returns an XLSX that reads back with the report values', async () => {
    const res = await call(10, 'xlsx');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/spreadsheetml/);
    const wb = XLSX.read(Buffer.from(await res.arrayBuffer()), { type: 'buffer' });
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets.Summary, { header: 1, defval: null });
    expect(rows.find((r) => r[0] === 'Total A1–C4 (declared stages, D excluded)')![1]).toBe(10 * 250 + 10 * 4);
    expect(rows.find((r) => r[0] === 'Module D (reported separately)')![1]).toBe(-100);
  });

  it('is refused on the free plan (402, upgrade) before anything is loaded', async () => {
    state.plan = 'free';
    const res = await call(10);
    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({ upgrade: true });
    expect(state.loads).toBe(0);
  });

  it("does not reveal another team's variant", async () => {
    const res = await call(99);
    expect(res.status).toBe(404);
    state.teamId = 2;
    expect((await call(10)).status).toBe(404);
    expect(state.loads).toBe(0);
  });

  it('needs a session, a known format and a finished variant', async () => {
    expect((await call(10, 'docx')).status).toBe(400);
    state.status = 'matching';
    expect((await call(10)).status).toBe(409);
    state.teamId = null;
    expect((await call(10)).status).toBe(401);
    expect(state.loads).toBe(0);
  });
});
