import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractStages, normalizeQuarryProduct, quarrySearchSchema, summarizeCandidate } from '@/lib/quarry/normalize';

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
