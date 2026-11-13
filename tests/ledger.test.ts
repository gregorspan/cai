import { describe, expect, it } from 'vitest';
import { CALC_VERSION, METHOD_VERSION, computeVariant, type EngineLine } from '@/lib/calc/engine';
import {
  applyLedger,
  currentResults,
  planLedger,
  resultsToStore,
  totalsFromResults,
  type StoredResult,
} from '@/lib/calc/ledger';
import { concreteVariantLines, fixtureEpd } from './helpers';

const V1 = new Date('2026-01-10T08:00:00Z');
const V2 = new Date('2026-03-02T09:30:00Z');
const T1 = new Date('2026-01-11T00:00:00Z');
const T2 = new Date('2026-03-03T00:00:00Z');
/** Model version the recalculations below run on. */
const MV = 70;
const SCOPE = { variantId: 7, modelVersionId: MV };

/** Concrete variant with every EPD given an id, so stamps can be checked. */
async function lines(): Promise<EngineLine[]> {
  return (await concreteVariantLines()).map((l) =>
    l.match?.epd ? { ...l, match: { ...l.match, epd: { ...l.match.epd, id: Number(l.match.epd.externalId.split(':')[0]) } } } : l
  );
}

/** First recalculation into an empty ledger. */
async function firstRun(epdVersion: Date = V1) {
  const ls = await lines();
  const next = resultsToStore(SCOPE, computeVariant(ls), () => epdVersion);
  const plan = planLedger([], next, MV);
  return { ls, ledger: applyLedger([], plan, { nextId: 1, now: T1 }) };
}

describe('result stamping', () => {
  it('stamps method version, calc version, EPD id and EPD version on every row', async () => {
    const { ledger } = await firstRun();
    expect(ledger.length).toBeGreaterThan(0);
    for (const r of ledger) {
      expect(r.methodVersion).toBe(METHOD_VERSION);
      expect(r.calcVersion).toBe(CALC_VERSION);
      expect(r.epdId).not.toBeNull();
      expect(r.epdVersion).toEqual(V1);
      expect(r.isCurrent).toBe(true);
    }
  });

  it('only stores included lines', async () => {
    const ls = await lines();
    const result = computeVariant(ls);
    const ids = new Set(resultsToStore(SCOPE, result, () => V1).map((r) => r.lineItemId));
    for (const l of result.lines) expect(ids.has(l.lineItemId)).toBe(l.included && l.stages.length > 0);
  });
});

describe('append-only ledger', () => {
  it('recalculating with nothing changed writes nothing', async () => {
    const { ls, ledger } = await firstRun();
    const plan = planLedger(ledger, resultsToStore(SCOPE, computeVariant(ls), () => V1), MV);
    expect(plan.insert).toEqual([]);
    expect(plan.supersede).toEqual([]);
    expect(plan.keep).toHaveLength(ledger.length);
  });

  it('recalculating after an EPD changes inserts a new row with the new EPD version and leaves the old row unchanged', async () => {
    const { ls, ledger } = await firstRun();
    const concreteId = 2432;
    // The concrete EPD is re-fetched with a new A1-A3 value (new dataset version).
    const changed = ls.map((l) =>
      l.match?.epd?.id === concreteId
        ? { ...l, match: { ...l.match, epd: { ...l.match.epd, stages: { ...l.match.epd.stages, 'A1-A3': (l.match.epd.stages['A1-A3'] ?? 0) * 0.8 } } } }
        : l
    );
    const next = resultsToStore(SCOPE, computeVariant(changed), (id) => (id === concreteId ? V2 : V1));
    const plan = planLedger(ledger, next, MV);

    // only concrete rows change; all other rows are kept as they are
    expect(plan.insert.length).toBeGreaterThan(0);
    expect(plan.insert.every((r) => r.epdId === concreteId && r.epdVersion === V2)).toBe(true);
    expect(plan.supersede).toHaveLength(plan.insert.length);

    const after = applyLedger(ledger, plan, { nextId: 1000, now: T2 });
    expect(after).toHaveLength(ledger.length + plan.insert.length);

    for (const old of ledger) {
      const now = after.find((r) => r.id === old.id)!;
      // values and stamps of the old row never change
      const { isCurrent: _a, supersededBy: _b, supersededAt: _c, ...oldValues } = old;
      const { isCurrent: _d, supersededBy: _e, supersededAt: _f, ...nowValues } = now;
      expect(nowValues).toEqual(oldValues);
      if (old.epdId === concreteId) {
        expect(now.isCurrent).toBe(false);
        expect(now.supersededAt).toEqual(T2);
        const replacement = after.find((r) => r.id === now.supersededBy)!;
        expect(replacement.isCurrent).toBe(true);
        expect(replacement.epdVersion).toEqual(V2);
        expect(replacement.epdId).toBe(concreteId);
        expect(replacement.lineItemId).toBe(old.lineItemId);
        expect(replacement.stage).toBe(old.stage);
        expect(replacement.kgCo2e).toBeCloseTo(old.stage === 'A1-A3' ? old.kgCo2e * 0.8 : old.kgCo2e, 6);
      } else {
        expect(now).toEqual(old);
      }
    }
  });

  it('a new EPD version alone (same values) is a new row', async () => {
    const { ls, ledger } = await firstRun();
    const plan = planLedger(ledger, resultsToStore(SCOPE, computeVariant(ls), () => V2), MV);
    expect(plan.insert).toHaveLength(ledger.length);
    expect(plan.supersede.map((s) => s.id).sort((a, b) => a - b)).toEqual(ledger.map((r) => r.id));
  });

  it('a new method version supersedes every row', async () => {
    const { ls, ledger } = await firstRun();
    const next = resultsToStore(SCOPE, computeVariant(ls), () => V1).map((r) => ({ ...r, methodVersion: 'a1-d/v2' }));
    const after = applyLedger(ledger, planLedger(ledger, next, MV), { nextId: 1000, now: T2 });
    expect(currentResults(after).every((r) => r.methodVersion === 'a1-d/v2')).toBe(true);
    expect(after.filter((r) => !r.isCurrent)).toHaveLength(ledger.length);
  });

  it('a line that drops out is superseded without replacement', async () => {
    const { ls, ledger } = await firstRun();
    const rebar = ls.find((l) => l.match?.epd?.id === 1327)!;
    const rejected = ls.map((l) => (l.lineItemId === rebar.lineItemId ? { ...l, match: { ...l.match!, status: 'rejected' as const } } : l));
    const plan = planLedger(ledger, resultsToStore(SCOPE, computeVariant(rejected), () => V1), MV);
    expect(plan.insert).toEqual([]);
    const dropped = ledger.filter((r) => r.lineItemId === rebar.lineItemId).map((r) => r.id);
    expect(plan.supersede).toEqual(dropped.map((id) => ({ id, replacedBy: null })));
    const after = applyLedger(ledger, plan, { nextId: 1000, now: T2 });
    expect(currentResults(after).some((r) => r.lineItemId === rebar.lineItemId)).toBe(false);
  });

  it('ignores already superseded rows when planning', () => {
    const base = { variantId: 1, modelVersionId: MV, lineItemId: 1, stage: 'A1-A3' as const, calcVersion: CALC_VERSION, methodVersion: METHOD_VERSION, epdId: 1, epdVersion: V1, createdAt: T1 };
    const stored: StoredResult[] = [
      { ...base, id: 1, kgCo2e: 50, isCurrent: false, supersededBy: 2, supersededAt: T2 },
      { ...base, id: 2, kgCo2e: 40, isCurrent: true, supersededBy: null, supersededAt: null },
    ];
    const plan = planLedger(stored, [{ ...base, kgCo2e: 50 }], MV);
    expect(plan.supersede).toEqual([{ id: 2, replacedBy: '1|A1-A3' }]);
    expect(plan.insert).toHaveLength(1);
  });
});

describe('only current rows feed totals and comparisons', () => {
  it('totals from stored results equal the engine totals after a recalculation', async () => {
    const { ls, ledger } = await firstRun();
    const changed = ls.map((l) =>
      l.match?.epd?.id === 2432 ? { ...l, match: { ...l.match, epd: { ...fixtureEpd(2432), id: 2432, stages: { 'A1-A3': 100 } } } } : l
    );
    const result = computeVariant(changed);
    const after = applyLedger(ledger, planLedger(ledger, resultsToStore(SCOPE, result, () => V2), MV), { nextId: 1000, now: T2 });

    // the ledger now holds superseded rows, which must not be counted
    expect(after.some((r) => !r.isCurrent)).toBe(true);
    const totals = totalsFromResults(after, MV);
    expect(totals['A1-A3']).toBeCloseTo(result.totals['A1-A3'], 6);
    expect(totals.D).toBeCloseTo(result.totals.D, 6);
    const allRows = after.reduce((a, r) => a + (r.stage === 'A1-A3' ? r.kgCo2e : 0), 0);
    expect(allRows).not.toBeCloseTo(result.totals['A1-A3'], 0);
  });

  it('comparing two variants uses current rows only', () => {
    const row = (id: number, variantId: number, kg: number, isCurrent: boolean) => ({ id, variantId, modelVersionId: variantId * 10, stage: 'A1-A3' as const, kgCo2e: kg, isCurrent });
    const ledger = [row(1, 1, 500, false), row(2, 1, 300, true), row(3, 2, 350, true), row(4, 2, 900, false)];
    const a = totalsFromResults(ledger.filter((r) => r.variantId === 1), 10)['A1-A3'];
    const b = totalsFromResults(ledger.filter((r) => r.variantId === 2), 20)['A1-A3'];
    expect([a, b]).toEqual([300, 350]);
    expect(a < b).toBe(true);
  });
});

describe('results are scoped to a model version', () => {
  it('recalculating version 2 supersedes only version-2 rows and leaves version-1 rows current for version 1', async () => {
    const MV1 = 101;
    const MV2 = 102;
    const base = await lines();
    // Each version has its own line items (version 2 is a re-import with new ids and +10 % quantities).
    const v2Lines = base.map((l) => ({ ...l, lineItemId: l.lineItemId + 10_000, quantity: l.quantity * 1.1 }));
    const v1Rows = resultsToStore({ variantId: 7, modelVersionId: MV1 }, computeVariant(base), () => V1);
    const v2Rows = resultsToStore({ variantId: 7, modelVersionId: MV2 }, computeVariant(v2Lines), () => V1);
    let ledger = applyLedger([], planLedger([], v1Rows, MV1), { nextId: 1, now: T1 });
    ledger = applyLedger(ledger, planLedger(ledger, v2Rows, MV2), { nextId: 1000, now: T1 });
    const v1Before = structuredClone(ledger.filter((r) => r.modelVersionId === MV1));
    const v1Totals = totalsFromResults(ledger, MV1);

    // Recalculate version 2 after the concrete EPD got a new dataset version.
    const next = resultsToStore({ variantId: 7, modelVersionId: MV2 }, computeVariant(v2Lines), () => V2);
    const plan = planLedger(ledger, next, MV2);
    const v2Ids = new Set(ledger.filter((r) => r.modelVersionId === MV2).map((r) => r.id));
    expect(plan.supersede.length).toBe(v2Ids.size);
    expect(plan.supersede.every((s) => v2Ids.has(s.id))).toBe(true);
    ledger = applyLedger(ledger, plan, { nextId: 2000, now: T2 });

    // Version 1 is untouched: same rows, all still current, same totals.
    expect(ledger.filter((r) => r.modelVersionId === MV1)).toEqual(v1Before);
    expect(currentResults(ledger, MV1)).toHaveLength(v1Before.length);
    expect(totalsFromResults(ledger, MV1)).toEqual(v1Totals);
    // Version 2: old rows superseded, new rows current with the new EPD version.
    expect(ledger.filter((r) => v2Ids.has(r.id)).every((r) => !r.isCurrent && r.supersededAt === T2)).toBe(true);
    expect(currentResults(ledger, MV2).every((r) => r.epdVersion === V2)).toBe(true);
    expect(totalsFromResults(ledger, MV2)['A1-A3']).toBeCloseTo(v1Totals['A1-A3'] * 1.1, 6);
  });

  it('refuses rows of another version', () => {
    const row = { variantId: 7, modelVersionId: 1, lineItemId: 1, stage: 'A1-A3' as const, kgCo2e: 1, calcVersion: CALC_VERSION, methodVersion: METHOD_VERSION, epdId: null, epdVersion: null };
    expect(() => planLedger([], [row], 2)).toThrow(/version 1, not 2/);
  });
});
