import * as XLSX from 'xlsx';
import { z } from 'zod';
import { normalizeUnit, type CanonicalUnit } from '@/lib/calc/units';

/**
 * Bill-of-quantities parser. The BOQ is the source of truth for quantities.
 * Layout observed in the hackathon files: see docs/INPUT_FORMATS.md.
 */

export const BOQ_FIELDS = [
  'global_id',
  'element_type',
  'code',
  'description',
  'storey',
  'layer',
  'material_text',
  'category',
  'thickness',
  'quantity_m3',
  'quantity_m2',
  'quantity_kg',
  'density',
  'quantity',
  'unit',
] as const;
export type BoqField = (typeof BOQ_FIELDS)[number];
export type ColumnMapping = Partial<Record<BoqField, number>>;

export const columnMappingSchema = z.object({
  headerRowIndex: z.number().int().min(0),
  columns: z.record(z.enum(BOQ_FIELDS), z.number().int().min(0)),
});
export type LlmColumnMapping = z.infer<typeof columnMappingSchema>;

/** Optional fallback: given the first rows of a sheet, return a column mapping. */
export type ColumnMapper = (input: {
  sheetName: string;
  rows: unknown[][];
}) => Promise<LlmColumnMapping | null>;

export type ParsedLineItem = {
  rowIndex: number; // 0-based index of the row in the sheet
  code: string | null;
  description: string;
  materialText: string;
  quantity: number;
  unit: CanonicalUnit;
  rawUnit: string;
  thicknessM: number | null;
  densityKgM3: number | null;
  ifcGlobalId: string | null;
  elementType: string | null;
  raw: Record<string, unknown>;
};

export type ParsedBoq = {
  sheetName: string;
  headerRowIndex: number;
  headers: string[];
  mapping: ColumnMapping;
  mappingSource: 'header' | 'llm';
  items: ParsedLineItem[];
  skipped: { rowIndex: number; reason: string; text: string }[];
};

const SYNONYMS: Record<BoqField, string[]> = {
  global_id: ['globalid', 'guid', 'ifcguid', 'ifc_globalid', 'global_id'],
  element_type: ['ifcclass', 'ifctype', 'ifc_class', 'elementtype', 'element_type', 'tip_elementa'],
  code: ['oznaka', 'sifra', 'code', 'pos', 'pozicija', 'postavka', 'item', 'st', 'rb', 'id'],
  description: ['ime', 'opis', 'description', 'naziv', 'name', 'opis_postavke', 'beschreibung'],
  storey: ['etaza', 'storey', 'level', 'nadstropje', 'geschoss'],
  layer: ['sloj', 'layer', 'schicht'],
  material_text: ['material', 'materijal', 'gradivo', 'werkstoff', 'baustoff'],
  category: ['kategorija', 'category', 'kategorie'],
  thickness: ['debelina_m', 'debelina', 'thickness', 'thickness_m', 'dicke', 'd_m'],
  quantity_m3: ['prostornina_m3', 'prostornina', 'volumen', 'volume', 'volume_m3', 'kolicina_m3'],
  quantity_m2: ['povrsina_m2', 'povrsina', 'area', 'area_m2', 'flache', 'kolicina_m2'],
  quantity_kg: ['masa_kg', 'masa', 'mass', 'mass_kg', 'teza', 'gewicht'],
  density: ['gostota_kg_m3', 'gostota', 'density', 'density_kg_m3', 'rohdichte'],
  quantity: ['kolicina', 'quantity', 'qty', 'menge', 'kol'],
  unit: ['enota', 'em', 'e_m', 'unit', 'einheit', 'mera', 'enota_mere'],
};

export function normalizeHeader(h: unknown): string {
  return String(h ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function mapHeaderRow(row: unknown[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  row.forEach((cell, idx) => {
    const h = normalizeHeader(cell);
    if (!h) return;
    for (const field of BOQ_FIELDS) {
      if (mapping[field] !== undefined) continue;
      if (SYNONYMS[field].includes(h)) {
        mapping[field] = idx;
        return;
      }
    }
  });
  return mapping;
}

function hasQuantity(m: ColumnMapping) {
  return (
    m.quantity_m3 !== undefined ||
    m.quantity_m2 !== undefined ||
    m.quantity_kg !== undefined ||
    (m.quantity !== undefined && m.unit !== undefined)
  );
}

function mappingScore(m: ColumnMapping) {
  if (m.material_text === undefined && m.description === undefined) return 0;
  if (!hasQuantity(m)) return 0;
  return Object.keys(m).length;
}

/** Parse a number from a cell: numbers pass through; strings accept "1.234,5" and "1,234.5". */
export function parseNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).trim().replace(/[\s\u00a0]/g, '');
  if (!s) return null;
  if (/^-?[\d.]+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?[\d,]+\.\d+$/.test(s)) s = s.replace(/,/g, '');
  else if (/^-?\d+,\d+$/.test(s)) s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const SUBTOTAL_RE = /^(skupaj|sku?paj|vsota|total|subtotal|zbir|ukupno|summe|gesamt|sum)\b/i;

function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

export async function parseBoq(
  data: ArrayBuffer | Uint8Array,
  opts: { mapper?: ColumnMapper } = {}
): Promise<ParsedBoq> {
  const wb = XLSX.read(data, { type: 'array' });
  let best: ParsedBoq | null = null;

  for (const sheetName of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
      header: 1,
      defval: null,
      blankrows: true,
      raw: true,
    });
    let headerRowIndex = -1;
    let mapping: ColumnMapping = {};
    let bestScore = 0;
    for (let i = 0; i < Math.min(rows.length, 30); i++) {
      const m = mapHeaderRow(rows[i] ?? []);
      const score = mappingScore(m);
      if (score > bestScore) {
        bestScore = score;
        mapping = m;
        headerRowIndex = i;
      }
    }
    if (headerRowIndex < 0) continue;
    const parsed = extractRows(sheetName, rows, headerRowIndex, mapping, 'header');
    if (!best || parsed.items.length > best.items.length) best = parsed;
  }

  if ((!best || best.items.length === 0) && opts.mapper) {
    for (const sheetName of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
        header: 1,
        defval: null,
        blankrows: true,
        raw: true,
      });
      const res = await opts.mapper({ sheetName, rows: rows.slice(0, 15) });
      if (!res) continue;
      const checked = columnMappingSchema.safeParse(res);
      if (!checked.success || !hasQuantity(checked.data.columns)) continue;
      const parsed = extractRows(
        sheetName,
        rows,
        checked.data.headerRowIndex,
        checked.data.columns,
        'llm'
      );
      if (!best || parsed.items.length > best.items.length) best = parsed;
    }
  }

  if (!best || best.items.length === 0) {
    throw new Error(
      'Could not find a bill-of-quantities table (need a material/description column and a quantity column).'
    );
  }
  return best;
}

function extractRows(
  sheetName: string,
  rows: unknown[][],
  headerRowIndex: number,
  mapping: ColumnMapping,
  mappingSource: 'header' | 'llm'
): ParsedBoq {
  const headers = (rows[headerRowIndex] ?? []).map(cellText);
  const items: ParsedLineItem[] = [];
  const skipped: ParsedBoq['skipped'] = [];
  const get = (row: unknown[], f: BoqField) =>
    mapping[f] === undefined ? null : row[mapping[f]!] ?? null;
  let context: string | null = null;

  for (let i = headerRowIndex + 1; i < rows.length; i++) {
    const row = rows[i] ?? [];
    const texts = row.map(cellText).filter(Boolean);
    if (texts.length === 0) continue; // empty row

    const material = cellText(get(row, 'material_text'));
    const desc = cellText(get(row, 'description'));
    const firstText = material || desc || texts[0];

    // Pick the quantity: volume, then area, then mass, then generic quantity + unit.
    const candidates: [BoqField, CanonicalUnit | null, string][] = [
      ['quantity_m3', 'm3', 'm3'],
      ['quantity_m2', 'm2', 'm2'],
      ['quantity_kg', 'kg', 'kg'],
    ];
    let quantity: number | null = null;
    let unit: CanonicalUnit | null = null;
    let rawUnit = '';
    for (const [f, u, label] of candidates) {
      const n = parseNumber(get(row, f));
      if (n !== null && n !== 0) {
        quantity = n;
        unit = u;
        rawUnit = headers[mapping[f]!] || label;
        break;
      }
    }
    if (quantity === null) {
      const n = parseNumber(get(row, 'quantity'));
      if (n !== null) {
        rawUnit = cellText(get(row, 'unit'));
        quantity = n;
        unit = normalizeUnit(rawUnit);
      }
    }

    if (quantity === null) {
      if (SUBTOTAL_RE.test(firstText)) {
        skipped.push({ rowIndex: i, reason: 'subtotal', text: texts.join(' | ') });
      } else {
        // Section header: keep as context for the following rows.
        context = texts.join(' ');
        skipped.push({ rowIndex: i, reason: 'section header (used as context)', text: context });
      }
      continue;
    }
    if (SUBTOTAL_RE.test(firstText)) {
      skipped.push({ rowIndex: i, reason: 'subtotal', text: texts.join(' | ') });
      continue;
    }
    if (!unit) {
      skipped.push({ rowIndex: i, reason: `unknown unit "${rawUnit}"`, text: texts.join(' | ') });
      continue;
    }
    if (!material && !desc) {
      skipped.push({ rowIndex: i, reason: 'no material or description', text: texts.join(' | ') });
      continue;
    }

    const tag = cellText(get(row, 'code'));
    const layer = cellText(get(row, 'layer'));
    const storey = cellText(get(row, 'storey'));
    const code = tag ? (layer ? `${tag}/${layer}` : tag) : null;
    const descParts = [
      context,
      [desc, tag].filter(Boolean).join(' '),
      storey,
      layer ? (layer.toUpperCase() === 'A' ? 'armatura' : `sloj ${layer}`) : '',
    ].filter(Boolean);

    const raw: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      if (h) raw[h] = row[idx] ?? null;
    });

    items.push({
      rowIndex: i,
      code,
      description: descParts.join(' · ') || material,
      materialText: material || desc,
      quantity,
      unit,
      rawUnit,
      thicknessM: parseNumber(get(row, 'thickness')),
      densityKgM3: parseNumber(get(row, 'density')),
      ifcGlobalId: cellText(get(row, 'global_id')) || null,
      elementType: cellText(get(row, 'element_type')) || null,
      raw,
    });
  }
  return { sheetName, headerRowIndex, headers, mapping, mappingSource, items, skipped };
}
