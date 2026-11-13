import { z } from 'zod';
import { BOQ_FIELDS, type ColumnMapper } from './boq';
import { callTool } from '@/lib/ai/llm';
import { optionalEnv } from '@/lib/env';

const mapColumnsSchema = z.object({
  headerRowIndex: z.number().int().min(0),
  columns: z.array(z.object({ field: z.enum(BOQ_FIELDS), column: z.number().int().min(0) })),
});

/** LLM (Gemini) fallback for unknown BOQ layouts: maps columns from the first 15 rows. */
export const llmColumnMapper: ColumnMapper = async ({ sheetName, rows }) => {
  if (!optionalEnv('GEMINI_API_KEY')) return null;
  const res = await callTool({
    system: 'You map the columns of a construction bill-of-quantities spreadsheet to fields. Only map columns that clearly hold that field.',
    effort: 'low',
    tool: {
      name: 'map_columns',
      description: `Map spreadsheet columns (0-based index) to fields. Fields: ${BOQ_FIELDS.join(', ')}. quantity_m3 / quantity_m2 / quantity_kg are quantity columns whose unit is fixed by the header; use quantity + unit when the unit is in its own column.`,
      inputSchema: {
        type: 'object',
        properties: {
          headerRowIndex: { type: 'integer', description: '0-based index of the header row' },
          columns: {
            type: 'array',
            items: {
              type: 'object',
              properties: { field: { type: 'string', enum: [...BOQ_FIELDS] }, column: { type: 'integer' } },
              required: ['field', 'column'],
              additionalProperties: false,
            },
          },
        },
        required: ['headerRowIndex', 'columns'],
        additionalProperties: false,
      },
      schema: mapColumnsSchema,
    },
    content: `Sheet "${sheetName}", first rows as JSON arrays:\n${JSON.stringify(rows)}`,
  });
  return { headerRowIndex: res.headerRowIndex, columns: Object.fromEntries(res.columns.map((c) => [c.field, c.column])) };
};
