import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { computeVariant, type EngineLine } from '@/lib/calc/engine';
import { lineItems } from '@/lib/db/schema';
import { ACTIVE_QUANTITY_SOURCES, QUANTITY_SOURCES, QUANTITY_SOURCE_LABEL, inferQuantitySource } from '@/lib/import/quantity-source';
import { concreteVariantLines } from './helpers';

const MIGRATION = readFileSync('lib/db/migrations/0004_quantity_source.sql', 'utf8');
const statements = MIGRATION.split('--> statement-breakpoint').map((s) => s.replace(/^--.*$/gm, '').trim());

/** The SQL backfill's CASE, evaluated in JS: lower(boq_filename) ~ '<regex>' → 'ifc', else 'excel'. */
function sqlBackfill(boqFilename: string | null): string {
  const m = MIGRATION.match(/lower\(coalesce\(v\."boq_filename", ''\)\) ~ '([^']+)' THEN 'ifc' ELSE 'excel'/);
  if (!m) throw new Error('backfill CASE not found in migration');
  return new RegExp(m[1]).test((boqFilename ?? '').toLowerCase()) ? 'ifc' : 'excel';
}

describe('quantity source values', () => {
  it('lists all values from the issue; only ifc, excel and manual are active', () => {
    expect([...QUANTITY_SOURCES]).toEqual(['ifc', 'excel', 'delivery_note', 'invoice', 'manual']);
    expect([...ACTIVE_QUANTITY_SOURCES]).toEqual(['ifc', 'excel', 'manual']);
    for (const s of QUANTITY_SOURCES) expect(QUANTITY_SOURCE_LABEL[s]).toBeTruthy();
  });

  it('is a required column on line_items', () => {
    expect(lineItems.source.name).toBe('source');
    expect(lineItems.source.notNull).toBe(true);
  });
});

describe('backfill decision (inferQuantitySource)', () => {
  const cases: [string | null, 'ifc' | 'excel'][] = [
    ['popis_Stavba_M_A_beton.xlsx', 'excel'],
    ['boq.xls', 'excel'],
    ['boq.csv', 'excel'],
    ['Stavba_M.ifc', 'ifc'],
    ['STAVBA_M.IFC', 'ifc'],
    ['model.ifczip', 'ifc'],
    ['model.ifcXML', 'ifc'],
    ['ifc-export.xlsx', 'excel'],
    ['', 'excel'],
    [null, 'excel'],
  ];

  it.each(cases)('%s → %s', (filename, expected) => {
    expect(inferQuantitySource({ filename })).toBe(expected);
  });

  it('the migration SQL makes the same decision as the code', () => {
    for (const [filename, expected] of cases) expect(sqlBackfill(filename)).toBe(expected);
  });
});

describe('migration 0004_quantity_source', () => {
  it('backfills existing rows before enforcing NOT NULL', () => {
    expect(statements).toHaveLength(4);
    expect(statements[0]).toBe('ALTER TABLE "line_items" ADD COLUMN "source" varchar(20);');
    expect(statements[1]).toMatch(/^UPDATE "line_items" AS li SET "source" = CASE .* FROM "variants" AS v WHERE v\."id" = li\."variant_id";$/);
    expect(statements[2]).toBe(`UPDATE "line_items" SET "source" = 'excel' WHERE "source" IS NULL;`);
    expect(statements[3]).toBe('ALTER TABLE "line_items" ALTER COLUMN "source" SET NOT NULL;');
  });

  it('is registered in the drizzle journal and snapshot', () => {
    const journal = JSON.parse(readFileSync('lib/db/migrations/meta/_journal.json', 'utf8'));
    expect(journal.entries.map((e: { tag: string }) => e.tag)).toContain('0004_quantity_source');
    const snap = JSON.parse(readFileSync('lib/db/migrations/meta/0004_snapshot.json', 'utf8'));
    expect(snap.tables['public.line_items'].columns.source).toMatchObject({ type: 'varchar(20)', notNull: true });
  });

  it('only touches line_items', () => {
    for (const s of statements) expect(s).toMatch(/"line_items"/);
    expect(MIGRATION).not.toMatch(/\b(DROP|DELETE|TRUNCATE)\b/i);
    expect(MIGRATION).not.toMatch(/"quantity"/);
  });
});

describe('calculation does not depend on source', () => {
  it('results are identical before and after the migration, for every source value', async () => {
    const lines = await concreteVariantLines();
    // Before the migration a line has no source; after it every line carries one.
    const before = computeVariant(lines, { gfaM2: 1000 });
    for (const source of QUANTITY_SOURCES) {
      const after = computeVariant(lines.map((l) => ({ ...l, source }) as EngineLine), { gfaM2: 1000 });
      expect(after).toEqual(before);
    }
  });

  it('mixed sources within one variant give the same totals', async () => {
    const lines = await concreteVariantLines();
    const before = computeVariant(lines);
    const mixed = lines.map((l, i) => ({ ...l, source: QUANTITY_SOURCES[i % QUANTITY_SOURCES.length] }) as EngineLine);
    expect(computeVariant(mixed)).toEqual(before);
  });

  it('the engine source never mentions the quantity source', () => {
    const engine = readFileSync('lib/calc/engine.ts', 'utf8');
    expect(engine).not.toMatch(/QuantitySource|quantity-source|\bl(ine)?\.source\b/);
  });
});
