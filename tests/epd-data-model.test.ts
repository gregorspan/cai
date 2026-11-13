import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractSplit, normalizeQuarryProduct, parseStandard, splitConsistency } from '@/lib/quarry/normalize';
import { normalizeSoda4lcaProcess } from '@/lib/epd/soda4lca-normalize';
import { currentQualityFlags, daysValid, isEpdValid, isGenericEpd, qualityWarnings } from '@/lib/epd/quality';

const quarry = (id: number) =>
  JSON.parse(JSON.parse(readFileSync(`data/fixtures/quarry/get_product_${id}.json`, 'utf8')).content[0].text);
const soda = (name: string) => JSON.parse(readFileSync(`data/fixtures/soda4lca/${name}.json`, 'utf8'));

describe('Quarry: GWP split and EPD metadata', () => {
  it('EPS 298: split per stage follows the GWP-total scenario choice', () => {
    const n = normalizeQuarryProduct(quarry(298))!;
    expect(n.split['A1-A3']).toEqual({ fossil: 39.12, biogenic: -4.76, luluc: 0.02 });
    // C4 uses scenario INC for GWP-total (highest), so the split uses C4:INC too
    expect(n.split.C4).toEqual({ fossil: 47.9, biogenic: 0, luluc: 0 });
    // D uses LAND (-3.55, highest)
    expect(n.split.D).toEqual({ fossil: -3.53, biogenic: -0.01, luluc: 0 });
    expect(n.epd).toMatchObject({
      scheme: 'ZAG',
      standard: 'EN 15804+A2',
      documentCode: 'EPD-22/0002',
      publicationDate: '2022-02-15',
      referenceYear: null,
    });
    expect(n.epd.qualityFlags).not.toContain('no_gwp_split');
    expect(n.epd.qualityFlags).not.toContain('gwp_split_inconsistent');
  });

  it('screed 6421: A1-A3 split summed from A1+A2+A3; swapped columns are flagged, not changed', () => {
    const n = normalizeQuarryProduct(quarry(6421))!;
    expect(n.split['A1-A3']!.luluc).toBeCloseTo(97.058069696379 + 24.731964150156 + 3.194792835302, 12);
    expect(n.split['A1-A3']!.fossil).toBeCloseTo(0.362429639939 + 0.016890151016 + 0.335448548433, 12);
    expect(n.epd.qualityFlags).toContain('gwp_split_inconsistent');
    expect(n.epd.scheme).toBe('EPD Italy');
    // GWP-total is untouched
    expect(n.stages['A1-A3']).toBeCloseTo(96.611431463862 + 24.706926645182 + 2.859240158224, 12);
  });

  it('Kiwa EPDs get their scheme from the Quarry source', () => {
    expect(normalizeQuarryProduct(quarry(2432))!.epd.scheme).toBe('Kiwa');
  });

  it('without the indicators block: no split, standard unknown, flagged no_gwp_split', () => {
    const p = quarry(298);
    const stripped = { ...p, documents: p.documents.map((d: object) => ({ ...d, indicators: [] })) };
    const n = normalizeQuarryProduct(stripped)!;
    expect(n.split).toEqual({});
    expect(n.epd.standard).toBeNull();
    expect(n.epd.qualityFlags).toContain('no_gwp_split');
    expect(n.stages['A1-A3']).toBe(34.37);
  });
});

describe('soda4LCA: GWP split and EPD metadata', () => {
  const uk = () =>
    normalizeSoda4lcaProcess({
      process: soda('process_43b57b61-b007-423e-4aac-08dbd56cc074'),
      flow: soda('flow_abdc4de7-3688-43e9-ed98-08dc3cdd4cc0'),
      baseUrl: 'https://data.environdec.com/resource',
    })!;

  it('reads scheme, standard, reference year and publication date', () => {
    expect(uk().epd).toMatchObject({
      scheme: 'The International EPD System',
      standard: 'EN 15804+A2',
      referenceYear: 2024,
      publicationDate: '2024-03-27',
      documentCode: 'EPD-IES-0011233:002 (S-P-11233)',
    });
  });

  it('split parts add up to GWP-total for A1-A3', () => {
    const n = uk();
    const s = n.split['A1-A3']!;
    expect(s.fossil).not.toBeNull();
    expect(s.fossil! + s.biogenic! + s.luluc!).toBeCloseTo(n.stages['A1-A3']!, 0);
    expect(n.epd.qualityFlags).not.toContain('no_gwp_split');
    expect(n.epd.qualityFlags).not.toContain('gwp_split_inconsistent');
  });
});

describe('split helpers', () => {
  it('extractSplit: a part is null when one of its keys is missing', () => {
    const split = extractSplit({ 'A1-A3': ['A1', 'A2', 'A3'], C4: ['C4'] }, { fossil: { A1: 1, A2: 2, A3: 3, C4: 4 }, biogenic: { A1: 1, A2: 1 }, luluc: null });
    expect(split['A1-A3']).toEqual({ fossil: 6, biogenic: null, luluc: null });
    expect(split.C4).toEqual({ fossil: 4, biogenic: null, luluc: null });
  });

  it('extractSplit: stages with no declared part are left out', () => {
    expect(extractSplit({ D: ['D'] }, { fossil: {}, biogenic: {}, luluc: {} })).toEqual({});
  });

  it('splitConsistency: parts that do not add up are flagged', () => {
    expect(splitConsistency({ 'A1-A3': 100 }, { 'A1-A3': { fossil: 98, biogenic: 1, luluc: 0.5 } }).flags).toEqual([]);
    expect(splitConsistency({ 'A1-A3': 100 }, { 'A1-A3': { fossil: 80, biogenic: 1, luluc: 0.5 } }).flags).toEqual(['gwp_split_inconsistent']);
  });

  it('parseStandard', () => {
    expect(parseStandard('EN 15804+A2 (EF 3.1)')).toBe('EN 15804+A2');
    expect(parseStandard('EN15804 + A1')).toBe('EN 15804+A1');
    expect(parseStandard('ISO 14025')).toBeNull();
  });
});

describe('data-quality flags', () => {
  it('expired is recomputed against today', () => {
    expect(currentQualityFlags(['link_average'], '2025-01-01', '2026-11-13')).toEqual(['expired', 'link_average']);
    expect(currentQualityFlags(['expired'], '2030-01-01', '2026-11-13')).toEqual([]);
    // no date: the stored flag stays
    expect(currentQualityFlags(['expired'], null, '2026-11-13')).toEqual(['expired']);
    expect(currentQualityFlags([], '2026-11-13', '2026-11-13')).toEqual([]);
  });

  it('validity helpers', () => {
    expect(isEpdValid('2026-11-12', '2026-11-13')).toBe(false);
    expect(isEpdValid(null, '2026-11-13')).toBeNull();
    expect(daysValid('2027-11-13', '2026-11-13')).toBe(365);
    expect(daysValid('2026-11-03', '2026-11-13')).toBe(-10);
  });

  it('warnings and generic data', () => {
    expect(qualityWarnings(['scenario_choice', 'link_average', 'en15804_a1', 'expired'])).toEqual(['expired', 'en15804_a1', 'link_average']);
    expect(isGenericEpd(['generic_dataset'])).toBe(true);
    expect(isGenericEpd(['scenario_choice'])).toBe(false);
  });
});
