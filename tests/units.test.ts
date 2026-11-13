import { describe, expect, it } from 'vitest';
import { convert, normalizeUnit } from '@/lib/calc/units';

describe('normalizeUnit', () => {
  it.each([
    ['m³', 'm3'], ['m3', 'm3'], ['M3', 'm3'], ['m²', 'm2'], ['M2', 'm2'],
    ['kom', 'pcs'], ['kos', 'pcs'], ['pcs', 'pcs'], ['Kom.', 'pcs'],
    ['t', 't'], ['Tonne', 't'], ['kg', 'kg'], ['1 m3', 'm3'], ['m', 'm'],
  ])('%s → %s', (raw, unit) => expect(normalizeUnit(raw)).toBe(unit));

  it('returns null for unknown units', () => {
    expect(normalizeUnit('m2 at 100mm')).toBeNull();
    expect(normalizeUnit('')).toBeNull();
    expect(normalizeUnit(null)).toBeNull();
  });
});

describe('convert', () => {
  it('same unit → factor 1', () => {
    expect(convert({ from: 'm3', to: 'm3' })).toMatchObject({ ok: true, factor: 1 });
    expect(convert({ from: 'pcs', to: 'pcs' })).toMatchObject({ ok: true, factor: 1 });
  });
  it('m3 → kg uses density', () => {
    expect(convert({ from: 'm3', to: 'kg', densityKgM3: 2400 })).toMatchObject({ ok: true, factor: 2400 });
  });
  it('m3 → t uses density / 1000', () => {
    expect(convert({ from: 'm3', to: 't', densityKgM3: 7850 })).toMatchObject({ ok: true, factor: 7.85 });
  });
  it('m2 → m3 uses thickness', () => {
    expect(convert({ from: 'm2', to: 'm3', thicknessM: 0.2 })).toMatchObject({ ok: true, factor: 0.2 });
  });
  it('m2 → kg uses thickness × density', () => {
    const c = convert({ from: 'm2', to: 'kg', thicknessM: 0.0125, densityKgM3: 700 });
    expect(c.ok).toBe(true);
    expect(c.factor).toBeCloseTo(8.75, 12);
  });
  it('m2 → t uses thickness × density / 1000', () => {
    const c = convert({ from: 'm2', to: 't', thicknessM: 0.1, densityKgM3: 470 });
    expect(c.factor).toBeCloseTo(0.047, 12);
  });
  it('kg ↔ t', () => {
    expect(convert({ from: 'kg', to: 't' })).toMatchObject({ ok: true, factor: 0.001 });
    expect(convert({ from: 't', to: 'kg' })).toMatchObject({ ok: true, factor: 1000 });
  });
  it('missing density → no result with a note naming density', () => {
    const c = convert({ from: 'm3', to: 'kg', densityKgM3: null });
    expect(c.ok).toBe(false);
    expect(c.note).toMatch(/density/);
    expect(c).toMatchObject({ missing: ['density'] });
  });
  it('missing thickness → no result with a note naming thickness', () => {
    const c = convert({ from: 'm2', to: 'm3' });
    expect(c.ok).toBe(false);
    expect(c.note).toMatch(/thickness/);
  });
  it('missing thickness and density are both reported', () => {
    const c = convert({ from: 'm2', to: 'kg' });
    expect(c).toMatchObject({ ok: false, missing: ['thickness', 'density'] });
  });
  it('unsupported conversions fail', () => {
    expect(convert({ from: 'm3', to: 'm2', thicknessM: 0.2 }).ok).toBe(false);
    expect(convert({ from: 'pcs', to: 'kg', densityKgM3: 10 }).ok).toBe(false);
    expect(convert({ from: 'm3', to: 'furlong' }).ok).toBe(false);
  });
  it('zero or negative density is treated as missing', () => {
    expect(convert({ from: 'm3', to: 'kg', densityKgM3: 0 }).ok).toBe(false);
  });
});

import { retryDelayMs } from '@/lib/ai/llm';
describe('Gemini 429 retry delay', () => {
  it('uses the server hint', () => expect(retryDelayMs('Please retry in 4.572s.')).toBe(5572));
  it('does not wait on daily quota', () => expect(retryDelayMs('Quota exceeded for metric: requests per day')).toBeNull());
});
