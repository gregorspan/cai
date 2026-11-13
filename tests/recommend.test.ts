import { describe, expect, it } from 'vitest';
import { ideaFor, recommend, type RecVariantInput } from '@/lib/recommend';

const v = (id: number, name: string, a1a3Kg: number, extra: Partial<RecVariantInput> = {}): RecVariantInput => ({
  id, name, a1a3Kg, acKg: null, perM2: null, coveragePct: 100, linesExcluded: 0, needsReview: 0, lines: [], ...extra,
});

describe('recommend', () => {
  it('ranks by A1–A3 and names the saving against the worst variant', () => {
    const r = recommend([v(1, 'A – beton', 200_000), v(2, 'C – les', 120_000), v(3, 'B – opeka', 160_000)]);
    expect(r.best?.name).toBe('C – les');
    expect(r.ranking.map((x) => x.name)).toEqual(['C – les', 'B – opeka', 'A – beton']);
    expect(r.headline).toBe('C – les has the lowest product-stage (A1–A3) embodied carbon: 40 % less than A – beton.');
    expect(r.ranking[2].diffKg).toBe(80_000);
  });

  it('calls near-equal variants a tie', () => {
    expect(recommend([v(1, 'A', 100_000), v(2, 'B', 98_000)]).headline).toMatch(/practically equal \(2 t CO₂e apart\)/);
  });

  it('warns when coverage makes the ranking unreliable', () => {
    const r = recommend([v(1, 'A', 100_000, { coveragePct: 70, linesExcluded: 6 }), v(2, 'B', 150_000)]);
    expect(r.caveats.join(' ')).toMatch(/A counts only 70 %/);
    expect(r.caveats.join(' ')).toMatch(/not fully comparable/);
  });

  it('suggests ideas for the biggest materials of the best variant', () => {
    const r = recommend([
      v(1, 'A', 100_000, { lines: [{ materialText: 'Beton C30/37', kg: 60_000 }, { materialText: 'XPS', kg: 25_000 }, { materialText: 'Beton C30/37', kg: 10_000 }, { materialText: 'Neznano', kg: 5_000 }] }),
    ]);
    expect(r.ideas.map((i) => [i.material, Math.round(i.share)])).toEqual([['Beton C30/37', 70], ['XPS', 25], ['Neznano', 5]]);
    expect(r.ideas[0].suggestion).toMatch(/CEM III/);
    expect(r.ideas[1].suggestion).toMatch(/wood-fibre/);
    expect(r.headline).toMatch(/only finished variant/);
  });

  it('keeps a variant with negative A1–A3 (timber) and warns about it', () => {
    const r = recommend([v(1, 'A – beton', 73_300), v(2, 'B – opeka', 49_600), v(3, 'C – les', -40_700)]);
    expect(r.best?.name).toBe('C – les');
    expect(r.headline).toBe('C – les has the lowest product-stage (A1–A3) embodied carbon: 114 t CO₂e less than A – beton.');
    expect(r.caveats[0]).toMatch(/wood stores CO₂.*flatters timber/);
  });

  it('ranks over the whole life (A–C) when every variant has it', () => {
    const r = recommend([
      v(1, 'A – beton', 73_300, { acKg: 88_300 }),
      v(2, 'B – opeka', 49_600, { acKg: 56_800 }),
      v(3, 'C – les', -40_700, { acKg: 62_800 }),
    ]);
    expect(r.basis).toBe('A-C');
    expect(r.ranking.map((x) => x.name)).toEqual(['B – opeka', 'C – les', 'A – beton']);
    expect(r.headline).toBe('B – opeka has the lowest whole-life (A–C) embodied carbon: 36 % less than A – beton.');
    expect(r.caveats[0]).toMatch(/Ranked over the whole life/);
  });

  it('returns nothing without results', () => {
    expect(recommend([]).best).toBeNull();
  });
});

describe('ideaFor (hackathon material names)', () => {
  it.each([
    ['Armirani beton C25/30', /CEM III/],
    ['Apneno-cementni omet', /plaster/],
    ['Armaturno jeklo B500B', /recycled content/],
    ['Opečni modularni blok', /porous blocks/],
    ['Toplotna izolacija XPS', /wood-fibre/],
    ['Kamena volna', /cellulose/],
    ['PVC okenski okvir', /timber frames/],
    ['Lesen okenski okvir (smreka)', /Already a low-carbon/],
    ['Križno lepljen les (CLT)', /Already a low-carbon/],
    ['Mavčno-kartonska plošča', /gypsum/],
    ['Bitumenska hidroizolacija', /membranes/],
    ['Stainless steel', /recycled content/],
  ])('%s', (name, re) => expect(ideaFor(name)).toMatch(re));
});
