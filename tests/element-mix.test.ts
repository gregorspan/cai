import { describe, expect, it } from 'vitest';
import { changeNote, CUSTOM_NOTE_PREFIX, customName, elementTagOf, isCustomMixNote, linesOfElement, linesWithTag, planBuildUp } from '@/lib/mix/element';

const line = (id: number, code: string | null, ifcGlobalId: string | null = null) => ({ id, code, ifcGlobalId });

describe('element tags', () => {
  it('takes the code before the slash', () => {
    expect(elementTagOf('P-STREHA/2')).toBe('P-STREHA');
    expect(elementTagOf('P-STREHA/A')).toBe('P-STREHA');
    expect(elementTagOf('V0-vhod')).toBe('V0-vhod');
    expect(elementTagOf(null)).toBeNull();
    expect(elementTagOf('  ')).toBeNull();
  });

  it('finds an element’s lines by GlobalId or tag', () => {
    const lines = [line(1, 'P-STREHA/1', 'g1'), line(2, 'P-STREHA/2'), line(3, 'P-MED1/1', 'g2'), line(4, null, 'g1')];
    expect(linesOfElement(lines, { globalId: 'g1', tag: 'P-STREHA' }).map((l) => l.id)).toEqual([1, 2, 4]);
    expect(linesOfElement(lines, { globalId: 'gX', tag: null })).toEqual([]);
    expect(linesWithTag(lines, 'P-MED1').map((l) => l.id)).toEqual([3]);
  });
});

describe('build-up swap', () => {
  it('replaces the element’s lines with the donor’s, re-pointed at this element', () => {
    const current = [line(1, 'P-STREHA/1', 'gA'), line(2, 'P-STREHA/2', 'gA'), line(3, 'SZ1-J/1', 'gW')];
    const donor = [line(10, 'P-STREHA/1', 'gC'), line(11, 'P-STREHA/2', 'gC'), line(12, 'P-STREHA/3', 'gC')];
    const plan = planBuildUp(current, donor, { globalId: 'gA', tag: 'P-STREHA' });
    expect(plan.keep.map((l) => l.id)).toEqual([3]);
    expect(plan.removed).toEqual([1, 2]);
    expect(plan.add.map((l) => [l.id, l.ifcGlobalId])).toEqual([[10, 'gA'], [11, 'gA'], [12, 'gA']]);
  });

  it('leaves other elements untouched when the element has no lines', () => {
    const current = [line(3, 'SZ1-J/1', 'gW')];
    const plan = planBuildUp(current, [line(10, 'P-STREHA/1', 'gC')], { globalId: 'gA', tag: 'P-STREHA' });
    expect(plan.keep).toEqual(current);
    expect(plan.add).toHaveLength(1);
  });
});

describe('custom variants', () => {
  it('recognises the note of a custom mix', () => {
    expect(isCustomMixNote(`${CUSTOM_NOTE_PREFIX} A – beton v1; P-STREHA: build-up as in C – les`)).toBe(true);
    expect(isCustomMixNote('Optimized copy of A – beton v1')).toBe(false);
    expect(isCustomMixNote(null)).toBe(false);
  });

  it('names and notes changes', () => {
    expect(customName('A – beton')).toBe('A – beton – custom');
    expect(changeNote('P-STREHA', { kind: 'buildup', globalId: 'g', fromVariantId: 3 }, 'C – les')).toBe('P-STREHA: build-up as in C – les');
    expect(changeNote('P-STREHA', { kind: 'epd', globalId: 'g', lineItemId: 1, epd: { source: 'epd', epdId: 2 } }, 'Beton → CLT')).toBe('P-STREHA: Beton → CLT');
  });
});
