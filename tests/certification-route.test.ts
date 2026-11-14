import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Certification routes: team scoping and input rules. Session, database and the service layer are
 * stubbed; route validation, the owner rule and the error mapping are the real code.
 */
const state = vi.hoisted(() => ({ teamId: 1 as number | null, role: 'member', updates: [] as unknown[], hasAssessment: true }));

vi.mock('@/lib/db/drizzle', () => ({
  db: { select: () => ({ from: () => ({ where: async () => [{ role: state.role }] }) }) },
  client: {},
}));
vi.mock('@/lib/auth/team', async (orig) => {
  const actual = await orig<typeof import('@/lib/auth/team')>();
  return {
    ...actual,
    requireTeam: async () => {
      if (state.teamId === null) throw new actual.HttpError(401, 'Sign in first');
      return { user: { id: 7 }, teamId: state.teamId };
    },
    requireProject: async (teamId: number, projectId: number) => {
      if (teamId !== 1 || projectId !== 5) throw new actual.HttpError(404, 'Project not found');
      return { id: 5, teamId: 1, name: 'Stavba M', buildingType: null, gfaM2: null };
    },
  };
});
vi.mock('@/lib/entitlements', async (orig) => {
  const actual = await orig<typeof import('@/lib/entitlements')>();
  return { ...actual, getEntitlements: async () => actual.FREE };
});
vi.mock('@/lib/certification/service', async () => {
  const { assess } = await import('@/lib/certification/assessment');
  const { LEED_V5_BDC_NC } = await import('@/lib/certification/catalogs/leed-v5-bdc-nc');
  const row = { id: 3, projectId: 5, schemeId: 'leed-v5-bdc-nc', catalogVersion: LEED_V5_BDC_NC.catalogVersion, targetLevel: null, designVariantId: null, baselineVariantId: null, isDemo: false };
  return {
    findAssessment: async () => (state.hasAssessment ? row : null),
    loadAssessment: async () => ({
      row,
      scheme: LEED_V5_BDC_NC,
      variants: [],
      actionStates: new Map(),
      assessment: assess({ scheme: LEED_V5_BDC_NC, states: new Map(), evidence: [], design: null, baseline: null, allStages: false, today: '2026-11-14' }, null, { projectId: 5, designVariantId: null, certificationHref: '/projects/5/certification' }),
    }),
    updateCriterion: async (_a: number, code: string, patch: unknown) => state.updates.push({ code, patch }),
    recordEvaluation: async () => {},
    historyOf: async () => [],
  };
});

const assessmentRoute = await import('@/app/api/projects/[id]/certification/route');
const criterionRoute = await import('@/app/api/projects/[id]/certification/criteria/[code]/route');
const params = (id: string, code?: string) => ({ params: Promise.resolve({ id, ...(code ? { code } : {}) }) });
const patchCriterion = (id: string, code: string, body: unknown) =>
  criterionRoute.PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify(body) }), params(id, code) as never);

beforeEach(() => {
  state.teamId = 1;
  state.role = 'member';
  state.updates = [];
  state.hasAssessment = true;
});

describe('certification routes', () => {
  it('returns the assessment of the team’s project', async () => {
    const res = await assessmentRoute.GET(new Request('http://x'), params('5'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.assessment.scheme.id).toBe('leed-v5-bdc-nc');
    expect(body.assessment.totals.substantiated).toBe(0);
  });
  it('answers 404 for another team’s project and 401 without a session', async () => {
    expect((await assessmentRoute.GET(new Request('http://x'), params('6'))).status).toBe(404);
    state.teamId = null;
    expect((await assessmentRoute.GET(new Request('http://x'), params('5'))).status).toBe(401);
  });
  it('answers 404 until an assessment exists', async () => {
    state.hasAssessment = false;
    expect((await assessmentRoute.GET(new Request('http://x'), params('5'))).status).toBe(404);
  });
  it('rejects points on prerequisites, unknown criteria and pathways, and N/A without a reason', async () => {
    expect((await patchCriterion('5', 'MRp2', { declaredPoints: 2 })).status).toBe(400);
    expect((await patchCriterion('5', 'XXc9', { declaredNote: 'x' })).status).toBe(404);
    expect((await patchCriterion('5', 'EAc3', { selectedPathways: ['made-up'] })).status).toBe(400);
    expect((await patchCriterion('5', 'LTc5', { notApplicable: true })).status).toBe(400);
    expect(state.updates).toHaveLength(0);
  });
  it('stores a declaration, but only owners may record a review outcome', async () => {
    expect((await patchCriterion('5', 'EAc3', { declaredPoints: 6, declaredNote: 'model' })).status).toBe(200);
    expect(state.updates).toHaveLength(1);
    expect((await patchCriterion('5', 'EAc3', { markedNotMet: true })).status).toBe(403);
    state.role = 'owner';
    expect((await patchCriterion('5', 'EAc3', { officialReference: 'GBCI-1', officialPoints: 4 })).status).toBe(400); // no official decision uploaded
  });
  it('rejects invalid structured answers with 400 and stores nothing', async () => {
    const res = await patchCriterion('5', 'MRp2', { data: { hardscape: 'maybe' } });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/hardscape/);
    expect((await patchCriterion('5', 'EAc3', { unknownField: true })).status).toBe(400);
    expect(state.updates).toHaveLength(0);
  });
});
