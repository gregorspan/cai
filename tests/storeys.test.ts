import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseIfc } from '@/lib/import/ifc';
import { parseBoq } from '@/lib/import/boq';
import {
  NO_STOREY,
  NOT_IN_MODEL,
  aggregateByStorey,
  balance,
  elementsByLine,
  splitByShares,
  splitQuantityByStorey,
  storeyShares,
  type StoreyElement,
  type StoreyLine,
} from '@/lib/calc/storeys';

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

const el = (o: Partial<StoreyElement> & { globalId: string }): StoreyElement => ({
  lineItemId: null,
  storeyName: null,
  storeyElevation: null,
  volumeM3: null,
  areaM2: null,
  ...o,
});

/** Deterministic PRNG (mulberry32). */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('storey extraction from IFC', () => {
  const STOREYS = [
    { name: 'TM-Temelji', elevationM: -0.5 },
    { name: 'PR-Pritličje', elevationM: 0 },
    { name: 'NS-Nadstropje', elevationM: 3 },
    { name: 'ST-Streha', elevationM: 6 },
  ];

  it.each(['A_beton', 'B_opeka', 'C_les'])('Stavba_M_%s.ifc: four storeys, every element on one', async (name) => {
    const parsed = await parseIfc(readFileSync(`data/hackathon/Stavba_M_${name}.ifc`));
    expect(parsed.storeys.map(({ name, elevationM }) => ({ name, elevationM }))).toEqual(STOREYS);
    expect(parsed.elements.length).toBe(44);
    for (const e of parsed.elements) {
      const s = STOREYS.find((x) => x.name === e.storeyName);
      expect(s, `${e.globalId} ${e.ifcType}`).toBeDefined();
      expect(e.storeyElevation).toBe(s!.elevationM);
    }
  });

  it('agrees with the BOQ storey column (Etaza) for every element', async () => {
    const parsed = await parseIfc(readFileSync('data/hackathon/Stavba_M_A_beton.ifc'));
    const boq = await parseBoq(readFileSync('data/hackathon/popis_Stavba_M_A_beton.xlsx'));
    const byGuid = new Map(parsed.elements.map((e) => [e.globalId, e]));
    let checked = 0;
    for (const it of boq.items) {
      const etaza = (it.raw as Record<string, unknown>)['Etaza'];
      const e = it.ifcGlobalId ? byGuid.get(it.ifcGlobalId) : undefined;
      if (!e || typeof etaza !== 'string') continue;
      expect(e.storeyName).toBe(etaza);
      checked++;
    }
    expect(checked).toBe(boq.items.length);
  });

  it('footings sit on the foundation storey', async () => {
    const parsed = await parseIfc(readFileSync('data/hackathon/Stavba_M_A_beton.ifc'));
    const footings = parsed.elements.filter((e) => e.ifcType === 'IfcFooting');
    expect(footings.length).toBeGreaterThan(0);
    for (const f of footings) expect(f.storeyName).toBe('TM-Temelji');
  });
});

describe('balance / splitByShares', () => {
  it('splits into parts that sum back exactly', () => {
    const r = rng(42);
    for (let n = 0; n < 2000; n++) {
      const total = r() * 10 ** Math.floor(r() * 8 - 2);
      const k = 1 + Math.floor(r() * 6);
      const w = Array.from({ length: k }, () => r() + 1e-6);
      const W = sum(w);
      const parts = splitByShares(total, w.map((x) => x / W));
      expect(sum(parts)).toBe(total);
      parts.forEach((p, i) => expect(p).toBeCloseTo((total * w[i]) / W, 9));
    }
  });

  it('classic float case: 0.1 split in thirds', () => {
    const parts = splitByShares(0.1, [1 / 3, 1 / 3, 1 / 3]);
    expect(sum(parts)).toBe(0.1);
  });

  it('balance leaves an already exact split alone', () => {
    expect(balance([1, 2, 3], 6)).toEqual([1, 2, 3]);
    expect(balance([], 0)).toEqual([]);
  });
});

describe('storeyShares / splitQuantityByStorey', () => {
  const ground = { storeyName: 'PR', storeyElevation: 0 };
  const first = { storeyName: 'NS', storeyElevation: 3 };

  it('a single storey takes the whole quantity', () => {
    const { parts } = splitQuantityByStorey(12.5, [el({ globalId: 'a', ...ground, volumeM3: 2 })]);
    expect(parts).toEqual([{ storey: { key: 'PR@0', name: 'PR', elevation: 0 }, share: 1, quantity: 12.5 }]);
  });

  it('splits by volume when every element has one', () => {
    const els = [
      el({ globalId: 'a', ...ground, volumeM3: 3, areaM2: 1 }),
      el({ globalId: 'b', ...first, volumeM3: 1, areaM2: 100 }),
      el({ globalId: 'c', ...ground, volumeM3: 4, areaM2: 1 }),
    ];
    const { basis, parts } = splitQuantityByStorey(80, els);
    expect(basis).toBe('volume');
    expect(parts.map((p) => [p.storey.name, p.quantity])).toEqual([['PR', 70], ['NS', 10]]);
  });

  it('falls back to area when a volume is missing', () => {
    const els = [
      el({ globalId: 'a', ...ground, volumeM3: null, areaM2: 30 }),
      el({ globalId: 'b', ...first, volumeM3: 5, areaM2: 10 }),
    ];
    const { basis, parts } = splitQuantityByStorey(40, els);
    expect(basis).toBe('area');
    expect(parts.map((p) => p.quantity)).toEqual([30, 10]);
  });

  it('falls back to element count when neither volume nor area is complete', () => {
    const els = [el({ globalId: 'a', ...ground }), el({ globalId: 'b', ...first, areaM2: 3 }), el({ globalId: 'c', ...first })];
    const { basis, parts } = splitQuantityByStorey(0.3, els);
    expect(basis).toBe('count');
    expect(parts[0].share).toBeCloseTo(1 / 3, 12);
    expect(sum(parts.map((p) => p.quantity))).toBe(0.3);
  });

  it('elements without a storey and lines without elements get their own buckets, last', () => {
    expect(storeyShares([]).shares).toEqual([{ storey: NOT_IN_MODEL, share: 1 }]);
    const { shares } = storeyShares([el({ globalId: 'x', volumeM3: 1 }), el({ globalId: 'y', ...first, volumeM3: 1 })]);
    expect(shares.map((s) => s.storey.key)).toEqual(['NS@3', NO_STOREY.key]);
  });

  it('orders storeys by elevation', () => {
    const { shares } = storeyShares([
      el({ globalId: 'r', storeyName: 'ST', storeyElevation: 6, volumeM3: 1 }),
      el({ globalId: 'f', storeyName: 'TM', storeyElevation: -0.5, volumeM3: 1 }),
      el({ globalId: 'g', ...ground, volumeM3: 1 }),
    ]);
    expect(shares.map((s) => s.storey.name)).toEqual(['TM', 'PR', 'ST']);
  });

  it('quantities sum back exactly on random inputs', () => {
    const r = rng(7);
    const storeys = [ground, first, { storeyName: 'ST', storeyElevation: 6 }];
    for (let n = 0; n < 500; n++) {
      const els = Array.from({ length: 1 + Math.floor(r() * 8) }, (_, i) =>
        el({ globalId: `e${i}`, ...storeys[Math.floor(r() * 3)], volumeM3: r() > 0.2 ? r() * 10 : null, areaM2: r() * 50 + 0.01 })
      );
      const q = r() * 1000;
      const { parts } = splitQuantityByStorey(q, els);
      expect(sum(parts.map((p) => p.quantity))).toBe(q);
      expect(sum(parts.map((p) => p.share))).toBeCloseTo(1, 12);
    }
  });
});

describe('elementsByLine', () => {
  it('uses the BOQ GlobalId plus reverse links, without duplicates', () => {
    const els = [
      el({ globalId: 'g1', lineItemId: 1 }),
      el({ globalId: 'g2', lineItemId: 1 }),
      el({ globalId: 'g3', lineItemId: null }),
    ];
    const m = elementsByLine(
      [
        { id: 1, ifcGlobalId: 'g1' },
        { id: 2, ifcGlobalId: 'g1' },
        { id: 3, ifcGlobalId: 'missing' },
      ],
      els
    );
    expect(m.get(1)!.map((e) => e.globalId)).toEqual(['g1', 'g2']);
    expect(m.get(2)!.map((e) => e.globalId)).toEqual(['g1']);
    expect(m.get(3)).toEqual([]);
  });
});

describe('aggregateByStorey', () => {
  const ground = { storeyName: 'PR', storeyElevation: 0 };
  const first = { storeyName: 'NS', storeyElevation: 3 };

  it('splits a line across storeys and keeps per-stage-group totals', () => {
    const lines: StoreyLine[] = [
      { lineItemId: 1, included: true, stages: [{ stage: 'A1-A3', kgCo2e: 300 }, { stage: 'C3', kgCo2e: 30 }, { stage: 'D', kgCo2e: -50 }] },
      { lineItemId: 2, included: true, stages: [{ stage: 'A1-A3', kgCo2e: 100 }, { stage: 'A4', kgCo2e: 10 }] },
      { lineItemId: 3, included: false, stages: [{ stage: 'A1-A3', kgCo2e: 999 }] },
      { lineItemId: 4, included: true, stages: [{ stage: 'A1-A3', kgCo2e: 5 }] },
    ];
    const elementsOf = new Map<number, StoreyElement[]>([
      [1, [el({ globalId: 'a', ...ground, volumeM3: 2 }), el({ globalId: 'b', ...first, volumeM3: 1 })]],
      [2, [el({ globalId: 'c', ...first, volumeM3: 1 })]],
      [3, [el({ globalId: 'd', ...ground, volumeM3: 1 })]],
    ]);
    const rows = aggregateByStorey(lines, elementsOf);
    expect(rows.map((r) => r.name)).toEqual(['PR', 'NS', NOT_IN_MODEL.name]);
    expect(rows[0].groups).toEqual({ product: 200, construction: 0, use: 0, eol: 20 });
    expect(rows[1].groups).toEqual({ product: 200, construction: 10, use: 0, eol: 10 });
    expect(rows[2].groups.product).toBe(5);
    expect(rows.map((r) => r.total)).toEqual([220, 220, 5]);
    expect(rows.map((r) => r.lines)).toEqual([1, 2, 1]);
  });

  it('totals per stage group sum back exactly, including to engine targets', () => {
    const r = rng(99);
    const storeys = [ground, first, { storeyName: 'ST', storeyElevation: 6 }, { storeyName: 'TM', storeyElevation: -0.5 }];
    for (let run = 0; run < 50; run++) {
      const lines: StoreyLine[] = [];
      const elementsOf = new Map<number, StoreyElement[]>();
      for (let i = 0; i < 60; i++) {
        lines.push({
          lineItemId: i,
          included: r() > 0.1,
          stages: [
            { stage: 'A1-A3', kgCo2e: r() * 20000 - 2000 },
            { stage: 'A4', kgCo2e: r() * 300 },
            { stage: 'C4', kgCo2e: r() * 100 },
          ],
        });
        if (r() > 0.1)
          elementsOf.set(
            i,
            Array.from({ length: 1 + Math.floor(r() * 4) }, (_, k) =>
              el({ globalId: `${i}-${k}`, ...storeys[Math.floor(r() * 4)], volumeM3: r() * 5, areaM2: r() * 20 })
            )
          );
      }
      // Engine-style target: per-stage totals first, then per group.
      const inc = lines.filter((l) => l.included);
      const stageSum = (st: string) => inc.reduce((a, l) => a + l.stages.filter((s) => s.stage === st).reduce((x, s) => x + s.kgCo2e, 0), 0);
      const targets = { product: stageSum('A1-A3'), construction: stageSum('A4') + stageSum('A5'), use: 0, eol: 0 + 0 + 0 + stageSum('C4') };

      const rows = aggregateByStorey(lines, elementsOf, targets);
      for (const [k, t] of Object.entries(targets) as [keyof typeof targets, number][]) {
        expect(sum(rows.map((x) => x.groups[k]))).toBe(t);
      }
      const plain = aggregateByStorey(lines, elementsOf);
      expect(sum(plain.map((x) => x.groups.product))).toBeCloseTo(targets.product, 6);
    }
  });

  it('does not hide a real mismatch against the target', () => {
    const rows = aggregateByStorey(
      [{ lineItemId: 1, included: true, stages: [{ stage: 'A1-A3', kgCo2e: 10 }] }],
      new Map([[1, [el({ globalId: 'a', ...ground, volumeM3: 1 })]]]),
      { product: 11 }
    );
    expect(rows[0].groups.product).toBe(10);
  });
});
