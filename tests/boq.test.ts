import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { parseBoq } from '@/lib/import/boq';
import { CANONICAL_UNITS } from '@/lib/calc/units';

const FILES = {
  A_beton: { rows: 126, materials: 15 },
  B_opeka: { rows: 114, materials: 15 },
  C_les: { rows: 116, materials: 16 },
} as const;

describe.each(Object.entries(FILES))('popis_Stavba_M_%s.xlsx', (name, expected) => {
  const load = () => parseBoq(readFileSync(`data/hackathon/popis_Stavba_M_${name}.xlsx`));

  it('finds the Elementi sheet and the header row', async () => {
    const p = await load();
    expect(p.sheetName).toBe('Elementi');
    expect(p.headerRowIndex).toBe(0);
    expect(p.mappingSource).toBe('header');
    expect(p.mapping).toMatchObject({ global_id: 0, element_type: 1, code: 2, description: 3, material_text: 6, thickness: 8, quantity_m2: 9, quantity_m3: 10, density: 11, quantity_kg: 12 });
  });

  it('parses every row with a numeric quantity and a normalized unit', async () => {
    const p = await load();
    expect(p.items.length).toBe(expected.rows);
    for (const it of p.items) {
      expect(Number.isFinite(it.quantity)).toBe(true);
      expect(it.quantity).toBeGreaterThan(0);
      expect(CANONICAL_UNITS).toContain(it.unit);
      expect(it.materialText).not.toBe('');
      expect(it.ifcGlobalId).toMatch(/^[0-9A-Za-z_$]{22}$/);
    }
    expect(new Set(p.items.map((i) => i.materialText)).size).toBe(expected.materials);
    expect(p.skipped).toEqual([]);
  });

  it('uses volume first, area for windows and doors', async () => {
    const p = await load();
    const window = p.items.find((i) => i.elementType === 'IfcWindow')!;
    expect(window.unit).toBe('m2');
    const rebar = p.items.find((i) => i.materialText === 'Armaturno jeklo B500B')!;
    expect(rebar.unit).toBe('m3');
    expect(rebar.densityKgM3).toBe(7850);
    expect(rebar.code).toMatch(/\/A$/);
  });
});

describe('generic layouts', () => {
  const book = (rows: unknown[][]) => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Popis');
    return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  };

  it('maps code/opis/količina/enota, skips sections and subtotals, keeps section context', async () => {
    const p = await parseBoq(
      book([
        ['Projekt X'],
        [],
        ['Šifra', 'Opis', 'Material', 'Količina', 'EM'],
        ['1', 'BETONSKA DELA', null, null, null],
        ['1.1', 'Temeljna plošča', 'Beton C25/30', '12,5', 'm³'],
        ['1.2', 'Armatura', 'B500B', 1.2, 't'],
        [null, 'Skupaj betonska dela', null, 99, null],
        ['2.1', 'Okna', 'PVC okno', 4, 'kom'],
        ['2.2', 'Neznano', 'X', 3, 'furlong'],
      ])
    );
    expect(p.headerRowIndex).toBe(2);
    expect(p.items.map((i) => [i.code, i.quantity, i.unit])).toEqual([
      ['1.1', 12.5, 'm3'],
      ['1.2', 1.2, 't'],
      ['2.1', 4, 'pcs'],
    ]);
    expect(p.items[0].description).toMatch(/^1 BETONSKA DELA/);
    expect(p.skipped.map((s) => s.reason)).toEqual(['section header (used as context)', 'subtotal', 'unknown unit "furlong"']);
  });

  it('falls back to the column mapper for unknown headers', async () => {
    const data = book([
      ['Col A', 'Col B', 'Col C', 'Col D'],
      ['Beton', 10, 'm3', 'x'],
    ]);
    await expect(parseBoq(data)).rejects.toThrow(/bill-of-quantities/);
    const p = await parseBoq(data, {
      mapper: async () => ({ headerRowIndex: 0, columns: { material_text: 0, quantity: 1, unit: 2 } }),
    });
    expect(p.mappingSource).toBe('llm');
    expect(p.items).toHaveLength(1);
  });
});
