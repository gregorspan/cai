import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { computeLine, type EngineEpd, type EngineLine } from '@/lib/calc/engine';
import {
  allowedCountries,
  compareSwap,
  DEFAULT_SUPPLIER_FILTER,
  epdValidity,
  filterCandidates,
  passesSupplierFilter,
  rejectCandidate,
  todayIso,
  validityLabel,
} from '@/lib/optimize/filters';
import { selectSwaps, type SwapOption } from '@/lib/optimize/select';
import {
  companyCountry,
  manufacturerCountry,
  normalizeCountry,
  normalizeQuarryProduct,
  quarryCompanySearchSchema,
  quarrySearchSchema,
} from '@/lib/quarry/normalize';
import { fixtureEpd } from './helpers';

const fixture = (name: string) =>
  JSON.parse(JSON.parse(readFileSync(`data/fixtures/quarry/${name}.json`, 'utf8')).content[0].text);

describe('supplier filter', () => {
  it('defaults to Slovenian suppliers only', () => {
    expect(DEFAULT_SUPPLIER_FILTER).toEqual({ slovenianOnly: true, includeNeighbours: false });
    expect(allowedCountries(DEFAULT_SUPPLIER_FILTER)).toEqual(['SI']);
    expect(passesSupplierFilter('SI', DEFAULT_SUPPLIER_FILTER)).toBe(true);
    expect(passesSupplierFilter('AT', DEFAULT_SUPPLIER_FILTER)).toBe(false);
  });

  it('neighbouring countries add AT, IT, HR, HU but not others', () => {
    const f = { slovenianOnly: true, includeNeighbours: true };
    expect(allowedCountries(f)).toEqual(['SI', 'AT', 'IT', 'HR', 'HU']);
    for (const c of ['SI', 'AT', 'IT', 'HR', 'HU', 'hr']) expect(passesSupplierFilter(c, f)).toBe(true);
    for (const c of ['DE', 'RS', 'BA', 'PT']) expect(passesSupplierFilter(c, f)).toBe(false);
  });

  it('off = any country, including unknown', () => {
    const f = { slovenianOnly: false, includeNeighbours: true };
    expect(allowedCountries(f)).toBeNull();
    expect(passesSupplierFilter('PT', f)).toBe(true);
    expect(passesSupplierFilter(null, f)).toBe(true);
  });

  it('unknown country never passes an active filter', () => {
    expect(passesSupplierFilter(null, DEFAULT_SUPPLIER_FILTER)).toBe(false);
    expect(passesSupplierFilter('', { slovenianOnly: true, includeNeighbours: true })).toBe(false);
  });
});

describe('EPD validity', () => {
  const today = '2026-11-13';

  it('valid_until ≥ today is valid; the last day counts', () => {
    expect(epdValidity('2026-11-13', today)).toMatchObject({ valid: true, daysLeft: 0, label: 'expires today' });
    expect(epdValidity('2026-11-14', today)).toMatchObject({ valid: true, daysLeft: 1, label: 'valid for 1 more day' });
    expect(epdValidity('2026-11-12', today)).toMatchObject({ valid: false, daysLeft: -1, label: 'expired 1 day ago' });
  });

  it('counts years and months', () => {
    expect(epdValidity('2030-07-07', today)).toMatchObject({ valid: true, daysLeft: 1332, label: 'valid for 3 more years 7 months' });
    expect(epdValidity('2027-02-15', today)).toMatchObject({ daysLeft: 94, label: 'valid for 3 more months' });
    expect(epdValidity('2026-11-29', today).label).toBe('valid for 16 more days');
    expect(validityLabel(366)).toBe('valid for 1 more year');
  });

  it('missing, unreadable or impossible dates are not valid', () => {
    for (const v of [null, undefined, '', 'unknown', '2030-02-31', '31.12.2030']) {
      expect(epdValidity(v, today)).toMatchObject({ valid: false, daysLeft: null, label: 'validity unknown' });
    }
  });

  it('accepts timestamps and Date for today', () => {
    expect(epdValidity('2030-04-24T00:00:00Z', new Date('2030-04-24T23:59:00Z'))).toMatchObject({ valid: true, daysLeft: 0, validUntil: '2030-04-24' });
    expect(todayIso(new Date('2026-11-13T22:00:00Z'))).toBe('2026-11-13');
  });
});

describe('filterCandidates', () => {
  const today = '2026-11-13';
  const cands = [
    { id: 'si-valid', country: 'SI', validUntil: '2027-02-15' },
    { id: 'si-expired', country: 'SI', validUntil: '2026-11-12' },
    { id: 'si-unknown', country: 'SI', validUntil: null },
    { id: 'at-valid', country: 'AT', validUntil: '2030-07-07' },
    { id: 'de-valid', country: 'DE', validUntil: '2030-04-24' },
    { id: 'none-valid', country: null, validUntil: '2030-01-01' },
  ];

  it('Slovenian only + valid EPD only', () => {
    const r = filterCandidates(cands, (c) => c, DEFAULT_SUPPLIER_FILTER, today);
    expect(r.kept.map((c) => c.id)).toEqual(['si-valid']);
    expect(r.summary).toEqual({ kept: 1, country: 3, expired: 1, validity_unknown: 1 });
  });

  it('with neighbours', () => {
    const r = filterCandidates(cands, (c) => c, { slovenianOnly: true, includeNeighbours: true }, today);
    expect(r.kept.map((c) => c.id)).toEqual(['si-valid', 'at-valid']);
  });

  it('validity is always applied, even with the country filter off', () => {
    const r = filterCandidates(cands, (c) => c, { slovenianOnly: false, includeNeighbours: false }, today);
    expect(r.kept.map((c) => c.id)).toEqual(['si-valid', 'at-valid', 'de-valid', 'none-valid']);
    expect(rejectCandidate({ country: 'SI', validUntil: '2020-01-01' }, { slovenianOnly: false, includeNeighbours: false }, today)).toBe('expired');
  });
});

describe('manufacturer country from Quarry fixtures', () => {
  it('normalizeCountry keeps ISO alpha-2 codes only', () => {
    expect(normalizeCountry('SI')).toBe('SI');
    expect(normalizeCountry(' at ')).toBe('AT');
    expect(normalizeCountry('Slovenia')).toBeNull();
    for (const region of ['EU', 'RER', 'GLO', 'EU-28']) expect(normalizeCountry(region)).toBeNull();
    expect(normalizeCountry('')).toBeNull();
    expect(normalizeCountry(null)).toBeNull();
  });

  it.each([
    [298, 'SI', 'JUB kemična industrija d.o.o.'],
    [9705, 'AT', 'Holcim Austria'],
    [6421, 'IT', 'Fornaci Calce Grigolin S.p.A. Medesano'],
    [2432, 'DE', 'K+B Kies und Beton GmbH'],
    [1327, 'DE', 'Huse & Philipp GmbH & Co. KG'],
  ])('get_product %i → %s', (id, country, manufacturer) => {
    const n = normalizeQuarryProduct(fixture(`get_product_${id}`))!;
    expect(n.epd.manufacturerCountry).toBe(country);
    expect(n.epd.manufacturer).toBe(manufacturer);
  });

  it('falls back to the EPD document company when the product has none', () => {
    const raw = fixture('get_product_9705');
    const n = normalizeQuarryProduct({ ...raw, company: null })!;
    expect(n.epd.manufacturerCountry).toBe('AT');
    expect(n.epd.manufacturer).toBe('Holcim Austria');
    expect(manufacturerCountry({ company: null }, null)).toBeNull();
    expect(manufacturerCountry({ company: { name: 'x', country: 'Slovenija' } }, { company: { country: 'SI' } })).toBe('SI');
  });

  it('get_company and search_companies', () => {
    expect(companyCountry(fixture('get_company_27'))).toBe('SI');
    expect(companyCountry(fixture('get_company_1116'))).toBe('SI');
    expect(companyCountry({ id: 1, name: 'x' })).toBeNull();
    expect(companyCountry('garbage')).toBeNull();
    const s = quarryCompanySearchSchema.parse(fixture('search_companies_si'));
    expect(s.items.length).toBeGreaterThan(0);
    expect(s.items.every((c) => normalizeCountry(c.country) === 'SI')).toBe(true);
  });

  it('search_products filtered by country SI returns Slovenian companies with ids', () => {
    const s = quarrySearchSchema.parse(fixture('search_products_beton_si_valid'));
    expect(s.items.length).toBeGreaterThan(0);
    for (const it of s.items) {
      expect(normalizeCountry(it.company?.country)).toBe('SI');
      expect(typeof it.company?.id).toBe('number');
    }
  });
});

describe('compareSwap (A4-inclusive, same rule on both sides)', () => {
  const line: EngineLine = {
    lineItemId: 1, rowIndex: 1, description: 'Plošča', materialText: 'Armirani beton C25/30', quantity: 10, unit: 'm3',
    match: null,
  };
  const at = (epd: EngineEpd) => computeLine({ ...line, match: { status: 'confirmed', confidence: 1, epd } });
  const holcim = fixtureEpd(9705); // AT, declares A4 = 6.36 per m3
  const kb = fixtureEpd(2432); // DE, no A4

  it('both declare A4 → A1-A3 + A4 on both sides', () => {
    const withA4: EngineEpd = { ...kb, stages: { ...kb.stages, A4: 20 } };
    const c = compareSwap([at(withA4)], [at(holcim)])!;
    expect(c.basis).toBe('A1-A3+A4');
    expect(c.currentKg).toBeCloseTo(10 * (241 + 20), 9);
    expect(c.alternativeKg).toBeCloseTo(10 * (123 + 6.36), 9);
  });

  it('only one side declares A4 → both compared on A1-A3', () => {
    const c = compareSwap([at(kb)], [at(holcim)])!;
    expect(c.basis).toBe('A1-A3');
    expect(c.currentKg).toBe(2410);
    expect(c.alternativeKg).toBe(1230);
    expect(c.note).toMatch(/current EPD does not declare/);
    const rev = compareSwap([at(holcim)], [at(kb)])!;
    expect(rev.basis).toBe('A1-A3');
    expect(rev.note).toMatch(/proposed EPD does not declare/);
  });

  it('A4 can flip a swap: a local product with lower transport wins', () => {
    // Same A1-A3; the alternative's declared transport is much shorter.
    const far: EngineEpd = { ...holcim, externalId: 'far', stages: { 'A1-A3': 120, A4: 30 } };
    const near: EngineEpd = { ...holcim, externalId: 'near', stages: { 'A1-A3': 125, A4: 5 } };
    const c = compareSwap([at(far)], [at(near)])!;
    expect(c.currentKg).toBe(1500);
    expect(c.alternativeKg).toBe(1300);
    expect(c.currentKg - c.alternativeKg).toBe(200); // on A1-A3 alone the swap would be worse (−50)
  });

  it('every line must declare A4 for it to count', () => {
    const withA4: EngineEpd = { ...kb, stages: { ...kb.stages, A4: 20 } };
    const line2 = { ...line, lineItemId: 2, quantity: 5 };
    const cur = [at(withA4), computeLine({ ...line2, match: { status: 'confirmed', confidence: 1, epd: withA4 } })];
    const alt = [at(holcim), computeLine({ ...line2, match: { status: 'confirmed', confidence: 1, epd: { ...holcim, stages: { 'A1-A3': 123 } } } })];
    expect(compareSwap(cur, alt)!.basis).toBe('A1-A3');
  });

  it('returns null when a line does not convert or counts differ', () => {
    const perKg: EngineEpd = { ...kb, declaredUnit: 'kg', densityKgM3: null };
    expect(compareSwap([at(kb)], [at(perKg)])).toBeNull();
    expect(compareSwap([at(kb)], [])).toBeNull();
    expect(compareSwap([], [])).toBeNull();
  });
});

describe('selectSwaps keeps supplier and validity details', () => {
  it('passes manufacturer, country and validity through', () => {
    const o: SwapOption = {
      groupKey: 'g', materialText: 'beton', lineItemIds: [1], currentKg: 2610, alternativeKg: 1293.6,
      current: { externalId: '2432:2935', productName: 'Beton', source: 'quarry', manufacturer: 'K+B', country: 'DE' },
      alternative: {
        externalId: '9705:5990', productName: 'ECOPact', source: 'quarry', quarryProductId: 9705, reason: '',
        manufacturer: 'Holcim Austria', country: 'AT', validUntil: '2030-07-07', validDaysLeft: 1332, validityLabel: 'valid for 3 more years 7 months',
      },
      basis: 'A1-A3+A4', basisNote: '', costDeltaEur: null, missingPrices: [],
    };
    const r = selectSwaps([o], 10000, 10);
    expect(r.swaps[0].alternative).toMatchObject({ manufacturer: 'Holcim Austria', country: 'AT', validUntil: '2030-07-07' });
    expect(r.swaps[0].savedKg).toBeCloseTo(1316.4, 9);
  });
});
