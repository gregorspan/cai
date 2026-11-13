import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { computeLine, type EngineEpd, type EngineLine } from '@/lib/calc/engine';
import { allowedCountries, compareGroup, DEFAULT_ORIGIN_FILTER, swapEligibility } from '@/lib/optimize/origin';
import { normalizeQuarryProduct } from '@/lib/quarry/normalize';
import { normalizeSoda4lcaProcess } from '@/lib/epd/soda4lca-normalize';

const TODAY = '2026-11-13';
const quarry = (id: number) =>
  normalizeQuarryProduct(JSON.parse(JSON.parse(readFileSync(`data/fixtures/quarry/get_product_${id}.json`, 'utf8')).content[0].text))!;

describe('manufacturer country', () => {
  it('Quarry: from the company', () => {
    expect(quarry(298).epd.manufacturerCountry).toBe('SI');
    expect(quarry(2432).epd.manufacturerCountry).toBe('DE');
    expect(quarry(6421).epd.manufacturerCountry).toBe('IT');
  });
  it('soda4LCA: from the production location', () => {
    const n = normalizeSoda4lcaProcess({
      process: JSON.parse(readFileSync('data/fixtures/soda4lca/process_91943d42-0064-4bc7-7347-08de6878b7e9.json', 'utf8')),
      flow: JSON.parse(readFileSync('data/fixtures/soda4lca/flow_b76fed91-091e-4ea8-8e03-566375edaa3a.json', 'utf8')),
    })!;
    expect(n.epd.manufacturerCountry).toBe('HU');
  });
});

describe('origin filter', () => {
  it('defaults to Slovenian suppliers only', () => {
    expect(DEFAULT_ORIGIN_FILTER).toEqual({ slovenianOnly: true, includeNeighbours: false });
    expect(allowedCountries(DEFAULT_ORIGIN_FILTER)).toEqual(['SI']);
    expect(allowedCountries({ slovenianOnly: true, includeNeighbours: true })).toEqual(['SI', 'AT', 'IT', 'HU', 'HR']);
    expect(allowedCountries({ slovenianOnly: false, includeNeighbours: true })).toBeNull();
  });

  it('country rules', () => {
    const valid = '2030-01-01';
    expect(swapEligibility({ manufacturerCountry: 'SI', validUntil: valid }, DEFAULT_ORIGIN_FILTER, TODAY)).toEqual({ ok: true });
    expect(swapEligibility({ manufacturerCountry: 'AT', validUntil: valid }, DEFAULT_ORIGIN_FILTER, TODAY)).toEqual({ ok: false, reason: 'country' });
    expect(swapEligibility({ manufacturerCountry: 'AT', validUntil: valid }, { slovenianOnly: true, includeNeighbours: true }, TODAY)).toEqual({ ok: true });
    expect(swapEligibility({ manufacturerCountry: 'DE', validUntil: valid }, { slovenianOnly: true, includeNeighbours: true }, TODAY)).toEqual({ ok: false, reason: 'country' });
    expect(swapEligibility({ manufacturerCountry: null, validUntil: valid }, DEFAULT_ORIGIN_FILTER, TODAY)).toEqual({ ok: false, reason: 'country_unknown' });
    expect(swapEligibility({ manufacturerCountry: 'DE', validUntil: valid }, { slovenianOnly: false, includeNeighbours: false }, TODAY)).toEqual({ ok: true });
  });

  it('valid EPD only is always on, including when the country filter is off', () => {
    const any = { slovenianOnly: false, includeNeighbours: false };
    expect(swapEligibility({ manufacturerCountry: 'SI', validUntil: '2026-11-12' }, any, TODAY)).toEqual({ ok: false, reason: 'expired' });
    expect(swapEligibility({ manufacturerCountry: 'SI', validUntil: TODAY }, any, TODAY)).toEqual({ ok: true });
    expect(swapEligibility({ manufacturerCountry: 'SI', validUntil: null }, any, TODAY)).toEqual({ ok: false, reason: 'validity_unknown' });
  });
});

describe('compareGroup: transport (A4)', () => {
  const epd = (stages: EngineEpd['stages']): EngineEpd => ({
    source: 'test', externalId: JSON.stringify(stages), productName: 'x', declaredUnit: 'm3', declaredUnitAmount: 1, densityKgM3: null, stages,
  });
  const line = (e: EngineEpd, quantity = 10): EngineLine => ({
    lineItemId: 1, rowIndex: 1, description: '', materialText: 'beton', quantity, unit: 'm3', match: { status: 'confirmed', confidence: 1, epd: e },
  });
  const run = (e: EngineEpd) => [computeLine(line(e))];

  it('counts A4 on both sides when both EPDs declare it', () => {
    // far-away product: lower A1-A3 but heavy transport; local one wins once A4 is counted
    const r = compareGroup(run(epd({ 'A1-A3': 200, A4: 40 })), run(epd({ 'A1-A3': 210, A4: 5 })))!;
    expect(r).toEqual({ currentKg: 2400, alternativeKg: 2150, transportCounted: true });
  });

  it('uses A1-A3 only when either side does not declare A4', () => {
    expect(compareGroup(run(epd({ 'A1-A3': 200 })), run(epd({ 'A1-A3': 210, A4: 5 })))).toEqual({ currentKg: 2000, alternativeKg: 2100, transportCounted: false });
    expect(compareGroup(run(epd({ 'A1-A3': 200, A4: 40 })), run(epd({ 'A1-A3': 210 })))).toEqual({ currentKg: 2000, alternativeKg: 2100, transportCounted: false });
  });

  it('returns null without A1-A3', () => {
    expect(compareGroup(run(epd({ A4: 1 })), run(epd({ 'A1-A3': 1, A4: 1 })))).toBeNull();
  });
});
