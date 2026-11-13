import { describe, expect, it } from 'vitest';
import { planVariants, variantNameFromFile } from '@/lib/import/pairing';

const f = (name: string) => ({ name });

describe('planVariants', () => {
  it('pairs the hackathon files by name regardless of order', () => {
    const files = ['Stavba_M_C_les.ifc', 'popis_Stavba_M_A_beton.xlsx', 'Stavba_M_A_beton.ifc', 'popis_Stavba_M_C_les.xlsx', 'popis_Stavba_M_B_opeka.xlsx', 'Stavba_M_B_opeka.ifc'].map(f);
    const { variants, unpairedIfc, ignored } = planVariants(files);
    expect(variants.map((v) => [v.boq.name, v.ifc?.name])).toEqual([
      ['popis_Stavba_M_A_beton.xlsx', 'Stavba_M_A_beton.ifc'],
      ['popis_Stavba_M_C_les.xlsx', 'Stavba_M_C_les.ifc'],
      ['popis_Stavba_M_B_opeka.xlsx', 'Stavba_M_B_opeka.ifc'],
    ]);
    expect(unpairedIfc).toEqual([]);
    expect(ignored).toEqual([]);
  });

  it('pairs a single BOQ with a single IFC even when names differ', () => {
    const { variants } = planVariants([f('quantities.xlsx'), f('house.ifc')]);
    expect(variants[0].ifc?.name).toBe('house.ifc');
  });

  it('keeps a BOQ without a model and reports leftovers', () => {
    const { variants, unpairedIfc, ignored } = planVariants([f('a_concrete.xlsx'), f('b_timber.xlsx'), f('b_timber.ifc'), f('c_steel.ifc'), f('notes.pdf')]);
    expect(variants.find((v) => v.boq.name === 'a_concrete.xlsx')?.ifc).toBeNull();
    expect(variants.find((v) => v.boq.name === 'b_timber.xlsx')?.ifc?.name).toBe('b_timber.ifc');
    expect(unpairedIfc.map((x) => x.name)).toEqual(['c_steel.ifc']);
    expect(ignored.map((x) => x.name)).toEqual(['notes.pdf']);
  });
});

describe('planVariants: different variants', () => {
  it('does not pair files that only share the project name', () => {
    const { variants, unpairedIfc } = planVariants([f('popis_Stavba_M_A_beton.xlsx'), f('popis_Stavba_M_C_les.xlsx'), f('Stavba_M_B_opeka.ifc')]);
    expect(variants.every((v) => v.ifc === null)).toBe(true);
    expect(unpairedIfc.map((x) => x.name)).toEqual(['Stavba_M_B_opeka.ifc']);
  });
});

describe('variantNameFromFile', () => {
  it('drops the extension and noise words', () => {
    expect(variantNameFromFile('popis_Stavba_M_A_beton.xlsx')).toBe('Stavba M A beton');
  });
});
