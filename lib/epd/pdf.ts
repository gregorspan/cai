import { z } from 'zod';
import { callTool, type ToolSpec } from '@/lib/ai/llm';
import { STAGES, type Stage } from '@/lib/calc/engine';
import { normalizeUnit } from '@/lib/calc/units';
import { sha256Hex } from '@/lib/receipt/canonical';
import { upsertEpd } from './store';

export const extractEpdSchema = z.object({
  product_name: z.string().min(1),
  manufacturer: z.string().nullable(),
  declared_unit: z.string().min(1),
  declared_unit_amount: z.number().positive(),
  density_kg_m3: z.number().positive().nullable(),
  valid_until: z.string().nullable(),
  document_code: z.string().nullable(),
  stages: z.array(z.object({ stage: z.enum(STAGES), gwp_total: z.number(), page: z.number().int().positive().nullable() })),
});
export type ExtractedEpd = z.infer<typeof extractEpdSchema>;

const extractTool: ToolSpec<ExtractedEpd> = {
  name: 'extract_epd',
  description: 'Extract the declared GWP-total values (kg CO2e per declared unit) and metadata from an EPD PDF exactly as printed.',
  inputSchema: {
    type: 'object',
    properties: {
      product_name: { type: 'string' },
      manufacturer: { type: ['string', 'null'] },
      declared_unit: { type: 'string', description: 'Unit of the declared/functional unit, e.g. m3, kg, t, m2, pcs.' },
      declared_unit_amount: { type: 'number', description: 'Amount of the declared unit, e.g. 1 or 1000.' },
      density_kg_m3: { type: ['number', 'null'], description: 'Only if printed in the EPD.' },
      valid_until: { type: ['string', 'null'], description: 'ISO date YYYY-MM-DD if printed.' },
      document_code: { type: ['string', 'null'], description: 'EPD registration number.' },
      stages: {
        type: 'array',
        description: 'Only modules with a printed GWP-total value. Use A1-A3 for the aggregated product stage. Omit modules marked ND/MND. For scenario variants pick none and omit the module.',
        items: {
          type: 'object',
          properties: {
            stage: { type: 'string', enum: [...STAGES] },
            gwp_total: { type: 'number' },
            page: { type: ['integer', 'null'], description: '1-based PDF page where the value is printed.' },
          },
          required: ['stage', 'gwp_total', 'page'],
          additionalProperties: false,
        },
      },
    },
    required: ['product_name', 'manufacturer', 'declared_unit', 'declared_unit_amount', 'density_kg_m3', 'valid_until', 'document_code', 'stages'],
    additionalProperties: false,
  },
  schema: extractEpdSchema,
};

export async function extractEpdFromPdf(pdf: Uint8Array): Promise<ExtractedEpd> {
  return callTool({
    system:
      'You read Environmental Product Declarations. Copy numbers exactly as printed (convert "1,23E+02" or "123,4" to plain numbers). Never estimate or fill in values that are not printed.',
    tool: extractTool,
    maxTokens: 8000,
    effort: 'medium',
    content: {
      pdfBase64: Buffer.from(pdf).toString('base64'),
      text: 'Extract the EPD metadata and the GWP-total value of every declared life-cycle module.',
    },
  });
}

/** Stores an extracted EPD as unconfirmed (source "pdf"); it is used only after the user confirms it. */
export async function saveExtractedEpd(ex: ExtractedEpd, pdf: Uint8Array, filename: string, teamId: number) {
  const stages: Partial<Record<Stage, number>> = {};
  const pages: Partial<Record<Stage, number | null>> = {};
  for (const s of ex.stages) {
    if (stages[s.stage] !== undefined) continue;
    stages[s.stage] = s.gwp_total;
    pages[s.stage] = s.page;
  }
  const a1a3Page = pages['A1-A3'] ?? null;
  const flags = ['pdf_extracted'];
  if (!normalizeUnit(ex.declared_unit)) flags.push('declared_unit_unsupported');
  if (stages['A1-A3'] === undefined) flags.push('no_a1a3');
  const id = await upsertEpd(
    {
      source: 'pdf',
      externalId: `team${teamId}:${sha256Hex(Buffer.from(pdf).toString('base64')).slice(0, 24)}`,
      productName: ex.product_name,
      manufacturer: ex.manufacturer,
      manufacturerCountry: null,
      category: null,
      declaredUnit: normalizeUnit(ex.declared_unit) ?? ex.declared_unit,
      declaredUnitAmount: ex.declared_unit_amount,
      densityKgM3: ex.density_kg_m3,
      validUntil: ex.valid_until,
      sourceUrl: null,
      pdfPage: a1a3Page,
      documentCode: ex.document_code,
      qualityFlags: flags,
      rawJson: { filename, extracted: ex },
      teamId,
      confirmed: false,
    },
    stages,
    pages
  );
  return id;
}
