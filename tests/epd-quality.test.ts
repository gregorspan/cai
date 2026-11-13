import { describe, expect, it } from 'vitest';
import {
  epdDataQuality,
  extractedMetadata,
  isExpired,
  isGeneric,
  parseEn15804,
  programOperatorLabel,
} from '@/lib/epd/quality';

const TODAY = '2026-11-13';
const codes = (e: Parameters<typeof epdDataQuality>[0]) => epdDataQuality(e, TODAY).map((w) => w.code);

describe('parseEn15804', () => {
  it.each([
    ['EN 15804:2012+A2:2019/AC:2021', 'EN 15804+A2'],
    ['EN 15804+A2', 'EN 15804+A2'],
    ['DIN EN 15804:2012-04+A1:2013', 'EN 15804+A1'],
    ['EN 15804+A1', 'EN 15804+A1'],
    ['A1', 'EN 15804+A1'],
    ['en 15804 +a2', 'EN 15804+A2'],
  ])('%s → %s', (text, std) => expect(parseEn15804(text)).toBe(std));
  it.each([null, undefined, '', 'EN 15804', 'ISO 14025', 'EN 15804+A12'])('%s → null', (text) => expect(parseEn15804(text)).toBeNull());
});

describe('data-quality flag: EN 15804+A1 (no GWP split)', () => {
  it('warns for +A1', () => expect(codes({ standard: 'EN 15804+A1', validUntil: '2030-01-01' })).toEqual(['en15804_a1']));
  it('reads the amendment from printed text', () => expect(codes({ standard: 'EN 15804:2012+A1:2013' })).toEqual(['en15804_a1']));
  it('does not warn for +A2 or unknown', () => {
    expect(codes({ standard: 'EN 15804+A2' })).toEqual([]);
    expect(codes({ standard: null })).toEqual([]);
  });
});

describe('data-quality flag: expired', () => {
  it('compares valid_until with today', () => {
    expect(isExpired('2026-11-12', TODAY)).toBe(true);
    expect(isExpired('2026-11-13', TODAY)).toBe(false);
    expect(isExpired('2030-04-24', TODAY)).toBe(false);
    expect(isExpired('2026-11-12T00:00:00Z', TODAY)).toBe(true);
  });
  it('ignores missing or unparseable dates', () => {
    expect(isExpired(null, TODAY)).toBe(false);
    expect(isExpired('12.11.2026', TODAY)).toBe(false);
  });
  it('warns, and keeps a source "expired" flag when no date is known', () => {
    expect(codes({ validUntil: '2024-01-31' })).toEqual(['expired']);
    expect(codes({ validUntil: null, qualityFlags: ['expired'] })).toEqual(['expired']);
    expect(codes({ validUntil: '2030-01-01', qualityFlags: ['expired'] })).toEqual([]);
  });
});

describe('data-quality flag: generic rather than product-specific', () => {
  it('uses specificity when known', () => {
    expect(isGeneric({ specificity: 'average' })).toBe(true);
    expect(isGeneric({ specificity: 'generic' })).toBe(true);
    expect(isGeneric({ specificity: 'specific', qualityFlags: ['link_average'] })).toBe(false);
  });
  it('falls back to source and normalizer flags for rows without specificity', () => {
    expect(isGeneric({ source: 'fallback' })).toBe(true);
    expect(isGeneric({ qualityFlags: ['link_average'] })).toBe(true);
    expect(isGeneric({ qualityFlags: ['link_reference_product'] })).toBe(true);
    expect(isGeneric({ source: 'quarry', qualityFlags: ['scenario_choice'] })).toBe(false);
  });
  it('warns', () => expect(codes({ specificity: 'average' })).toEqual(['generic']));
});

describe('epdDataQuality', () => {
  it('returns all warnings in a fixed order with label and message', () => {
    const w = epdDataQuality({ standard: 'EN 15804+A1', validUntil: '2020-01-01', specificity: 'generic' }, TODAY);
    expect(w.map((x) => x.code)).toEqual(['en15804_a1', 'expired', 'generic']);
    for (const x of w) {
      expect(x.label).toBeTruthy();
      expect(x.message).toBeTruthy();
    }
  });
  it('is empty for a current, product-specific +A2 EPD', () =>
    expect(codes({ source: 'quarry', standard: 'EN 15804+A2', validUntil: '2030-04-24', specificity: 'specific', qualityFlags: [] })).toEqual([]));
});

describe('programOperatorLabel', () => {
  it.each([
    ['kiwa', 'Kiwa-Ecobility Experts'],
    ['zag', 'ZAG'],
    ['epd_italy', 'EPDItaly'],
    ['IBU', 'IBU'],
    ['Institut Bauen und Umwelt e.V.', 'IBU'],
    ['EPD-Norge', 'EPD Norge'],
    ['ITB', 'ITB'],
    ['Some Operator', 'Some Operator'],
  ])('%s → %s', (v, label) => expect(programOperatorLabel(v)).toBe(label));
  it('null for empty', () => expect(programOperatorLabel('  ')).toBeNull());
});

describe('extractedMetadata (extract_epd answer → epds columns)', () => {
  const base = { document_code: 'EPD-IBU-1' };
  it('normalises operator, standard, year, date and specificity', () => {
    expect(
      extractedMetadata(
        { ...base, program_operator: 'Institut Bauen und Umwelt e.V. (IBU)', standard: 'EN 15804:2012+A1:2013', reference_year: 2019, publication_date: '2020-03-01', specificity: 'Average' },
        false
      )
    ).toEqual({ scheme: 'IBU', epdNumber: 'EPD-IBU-1', standard: 'EN 15804+A1', referenceYear: 2019, publicationDate: '2020-03-01', specificity: 'average' });
  });
  it('infers +A2 only from a printed GWP split', () => {
    expect(extractedMetadata(base, true).standard).toBe('EN 15804+A2');
    expect(extractedMetadata(base, false).standard).toBeNull();
  });
  it('drops values it cannot trust', () => {
    expect(extractedMetadata({ ...base, reference_year: 19, publication_date: 'March 2020', specificity: 'unknown' }, false)).toMatchObject({
      referenceYear: null, publicationDate: null, specificity: null,
    });
  });
});
