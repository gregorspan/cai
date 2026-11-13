import { describe, expect, it } from 'vitest';
import { computeVariant } from '@/lib/calc/engine';
import { concreteVariantLines } from './helpers';

describe('golden: Stavba M – A beton with confirmed fixture EPDs', () => {
  it('totals are stable', async () => {
    const v = computeVariant(await concreteVariantLines(), { gfaM2: null });
    expect({
      totals: v.totals,
      included: v.coverage.linesIncluded,
      excluded: v.excluded.length,
      byMaterial: v.byMaterial.map((b) => [b.key, b.lines, b.a1a3]),
      byElementType: v.byElementType.map((b) => [b.key, b.a1a3]),
      top3: v.hotspots.slice(0, 3).map((h) => [h.rowIndex, h.a1a3]),
    }).toMatchSnapshot();
  });

  it('every concrete line equals volume × 241 kg CO2e/m3', async () => {
    const v = computeVariant(await concreteVariantLines());
    for (const l of v.lines.filter((x) => x.materialText === 'Armirani beton C25/30')) {
      expect(l.a1a3).toBe(l.quantity * 1 * 241 / 1);
    }
  });
});
