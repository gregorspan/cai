import { describe, expect, it } from 'vitest';
import { selectSwaps, type SwapOption } from '@/lib/optimize/select';

const opt = (groupKey: string, currentKg: number, alternativeKg: number, id = groupKey + '-alt'): SwapOption => ({
  groupKey, materialText: groupKey, lineItemIds: [1], currentKg, current: null,
  alternative: { externalId: id, productName: id, source: 'quarry', quarryProductId: 1, reason: '' },
  alternativeKg, costDeltaEur: null, missingPrices: [],
});

describe('selectSwaps', () => {
  it('picks the largest savings first until the target is reached', () => {
    const r = selectSwaps([opt('a', 100, 90), opt('b', 500, 300), opt('c', 200, 100)], 1000, 25);
    expect(r.swaps.map((s) => s.groupKey)).toEqual(['b', 'c']);
    expect(r.savedKg).toBe(300);
    expect(r.targetReached).toBe(true);
    expect(r.otherOptions.map((s) => s.groupKey)).toEqual(['a']);
  });
  it('keeps only the best alternative per material and ignores non-savings', () => {
    const r = selectSwaps([opt('a', 100, 80, 'x'), opt('a', 100, 50, 'y'), opt('b', 100, 120)], 1000, 50);
    expect(r.swaps).toHaveLength(1);
    expect(r.swaps[0].alternative.externalId).toBe('y');
    expect(r.targetReached).toBe(false);
    expect(r.achievedPct).toBe(5);
  });
});
