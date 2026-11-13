import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractGwpSplit, extractStages, normalizeQuarryProduct, quarrySearchSchema, summarizeCandidate } from '@/lib/quarry/normalize';
import { epdDataQuality } from '@/lib/epd/quality';

const fixture = (name: string) =>
  JSON.parse(JSON.parse(readFileSync(`data/fixtures/quarry/${name}.json`, 'utf8')).content[0].text);

describe('search_products fixtures', () => {
  it.each(['beton_c25_30', 'armaturno_jeklo', 'eps', 'kamena_volna', 'cementni_estrih'])('%s parses', (f) => {
    const r = quarrySearchSchema.parse(fixture(`search_products_${f}`));
    expect(r.items.length).toBeGreaterThan(0);
    expect(typeof r.items[0].id).toBe('number');
  });
});

describe('normalizeQuarryProduct', () => {
  it('concrete 2432: m3, document values, implausible density ignored', () => {
    const n = normalizeQuarryProduct(fixture('get_product_2432'))!;
    expect(n.epd).toMatchObject({
      source: 'quarry', externalId: '2432:2935', productName: 'Beton C25/30 F3 GK16',
      manufacturer: 'K+B Kies und Beton GmbH', declaredUnit: 'm3', declaredUnitAmount: 1,
      densityKgM3: null, validUntil: '2030-04-24', documentCode: 'EPD-Kiwa-EE-199706-DE',
    });
    expect(n.epd.sourceUrl).toMatch(/^https:\/\/kiwa\.lca-data\.com/);
    expect(n.stages).toEqual({ 'A1-A3': 241, C1: 26.1, C2: 15.3, C3: 3.61, C4: 0.118, D: -9.33 });
    expect(n.epd.qualityFlags).toContain('density_implausible');
    expect(n.epd.qualityFlags).toContain('registry_document_disagree');
  });

  it('rebar 1327: declared per tonne, average EPD flagged', () => {
    const n = normalizeQuarryProduct(fixture('get_product_1327'))!;
    expect(n.epd).toMatchObject({ declaredUnit: 't', declaredUnitAmount: 1, externalId: '1327:1617' });
    expect(n.stages['A1-A3']).toBe(613);
    expect(n.stages.D).toBe(-58);
    expect(n.epd.qualityFlags).toContain('link_average');
  });

  it('EPS 298: scenario modules resolved deterministically, A4/A5 kept', () => {
    const n = normalizeQuarryProduct(fixture('get_product_298'))!;
    expect(n.stages).toMatchObject({ 'A1-A3': 34.37, A4: 0.03, A5: 5.89, C2: 0.09, C3: 0, C4: 47.9, D: -3.55 });
    expect(n.epd.qualityFlags).toContain('scenario_choice');
    expect(n.notes.some((x) => x.startsWith('C4: scenario "INC"'))).toBe(true);
  });

  it('screed 6421: 1000 kg declared unit, A1-A3 summed from A1+A2+A3, registry origin', () => {
    const n = normalizeQuarryProduct(fixture('get_product_6421'))!;
    expect(n.epd).toMatchObject({ declaredUnit: 'kg', declaredUnitAmount: 1000 });
    expect(n.stages['A1-A3']).toBeCloseTo(96.611431463862 + 24.706926645182 + 2.859240158224, 12);
    expect(n.epd.qualityFlags).toEqual(expect.arrayContaining(['a1a3_summed', 'registry_values_only']));
    expect(n.stages.A4).toBeUndefined();
  });

  it('is deterministic', () => {
    expect(normalizeQuarryProduct(fixture('get_product_298'))).toEqual(normalizeQuarryProduct(fixture('get_product_298')));
  });

  it('returns null when no document carries GWP', () => {
    const p = fixture('get_product_2432');
    expect(normalizeQuarryProduct({ ...p, documents: [] })).toBeNull();
  });

  it('summarizes candidates for the matching prompt', () => {
    expect(summarizeCandidate(fixture('get_product_1327'))).toMatchObject({ id: 1327, declared_unit: '1 t', a1a3_gwp: 613 });
  });
});

describe('extractStages', () => {
  it('never invents a stage', () => {
    expect(extractStages({ A1: 1, A2: 2 }).stages).toEqual({});
    expect(extractStages({ 'A1–A3': 5 }).stages).toEqual({ 'A1-A3': 5 });
  });
});

describe('plausibility flag', () => {
  it('flags an EPD declared per kg with an A1-A3 that is only plausible per tonne', () => {
    const p = fixture('get_product_6421');
    p.documents[0].document.declared_unit = { amount: 1, unit: 'kg', unit_text: 'kg', raw_amount: '1', parse_error: false };
    const n = normalizeQuarryProduct(p)!;
    expect(n.epd.qualityFlags).toContain('gwp_implausible');
  });
  it('does not flag the real per-1000 kg EPD', () => {
    expect(normalizeQuarryProduct(fixture('get_product_6421'))!.epd.qualityFlags).not.toContain('gwp_implausible');
  });
});

describe('EPD data model (#4) on the real fixtures', () => {
  it.each([
    ['get_product_2432', { scheme: 'Kiwa-Ecobility Experts', epdNumber: 'EPD-Kiwa-EE-199706-DE', publicationDate: '2025-04-24', specificity: 'specific' }],
    ['get_product_1327', { scheme: 'Kiwa-Ecobility Experts', epdNumber: 'EPD-Kiwa-EE-176977-DE', publicationDate: '2024-12-02', specificity: 'average' }],
    ['get_product_298', { scheme: 'ZAG', epdNumber: 'EPD-22/0002', publicationDate: '2022-02-15', specificity: 'specific' }],
    ['get_product_6421', { scheme: 'EPDItaly', epdNumber: 'EPD_PR-02-07.08-MSL1_2023_REV.1.0', publicationDate: '2026-04-28', specificity: 'specific' }],
  ])('%s: scheme, number, publication date, specificity', (f, expected) => {
    const n = normalizeQuarryProduct(fixture(f))!;
    expect(n.epd).toMatchObject(expected);
    // The captured answers print only GWP-total: no split, no standard, no reference year.
    expect(n.epd).toMatchObject({ standard: null, referenceYear: null });
    expect(n.gwpSplit).toEqual({});
  });

  it('data-quality warnings on the fixtures', () => {
    const q = (f: string, today: string) => epdDataQuality(normalizeQuarryProduct(fixture(f))!.epd, today).map((w) => w.code);
    expect(q('get_product_2432', '2026-11-13')).toEqual([]);
    expect(q('get_product_1327', '2026-11-13')).toEqual(['generic']); // Durchschnitts-EPD
    expect(q('get_product_298', '2027-02-16')).toEqual(['expired']); // valid until 2027-02-15
    expect(summarizeCandidate(fixture('get_product_1327'), '2030-01-01')).toMatchObject({
      scheme: 'Kiwa-Ecobility Experts', standard: null, data_quality: ['expired', 'generic'],
    });
  });

  it('reads the GWP split rows with the same module keys as GWP-total (+A2)', () => {
    const p = fixture('get_product_298');
    const block = p.documents[0].climate.find((c: { rows: { key: string }[] }) => c.rows.some((r) => r.key === 'GWP-total'));
    const total = block.rows.find((r: { key: string }) => r.key === 'GWP-total');
    const scale = (k: number) => Object.fromEntries(Object.entries(total.values as Record<string, number | null>).map(([m, v]) => [m, v === null ? null : +(v * k).toFixed(6)]));
    block.rows.push(
      { key: 'GWP-fossil', unit: total.unit, values: scale(0.9) },
      { key: 'GWP-biogenic', unit: total.unit, values: scale(0.1) },
      { key: 'GWP-luluc', unit: total.unit, values: { 'A1-A3': 0.01 } }
    );
    const n = normalizeQuarryProduct(p)!;
    const base = normalizeQuarryProduct(fixture('get_product_298'))!;
    expect(n.stages).toEqual(base.stages); // calculations unchanged
    expect(n.epd.standard).toBe('EN 15804+A2');
    expect(n.gwpSplit['A1-A3']).toEqual({ fossil: +(34.37 * 0.9).toFixed(6), biogenic: +(34.37 * 0.1).toFixed(6), luluc: 0.01 });
    // C4 comes from the highest scenario of GWP-total; the split uses that same scenario.
    expect(n.gwpSplit.C4).toEqual({ fossil: +(47.9 * 0.9).toFixed(6), biogenic: +(47.9 * 0.1).toFixed(6), luluc: null });
    expect(Object.keys(n.gwpSplit).every((s) => s in n.stages)).toBe(true);
  });
});

describe('extractGwpSplit', () => {
  it('sums A1+A2+A3 parts like GWP-total and stays null when a part is missing', () => {
    const { keys } = extractStages({ A1: 1, A2: 2, A3: 3, C4: 4 });
    expect(extractGwpSplit(keys, { fossil: { A1: 0.5, A2: 1, A3: 1.5, C4: 3 }, biogenic: { A1: 0.1, A3: 0.2 } })).toEqual({
      'A1-A3': { fossil: 3, biogenic: null, luluc: null },
      C4: { fossil: 3, biogenic: null, luluc: null },
    });
  });
  it('omits stages without any split value', () => {
    const { keys } = extractStages({ 'A1-A3': 5 });
    expect(extractGwpSplit(keys, {})).toEqual({});
  });
});
