import { z } from 'zod';
import { callTool, type ToolSpec } from '@/lib/ai/llm';
import { STAGES, type Stage } from '@/lib/calc/engine';
import { normalizeUnit } from '@/lib/calc/units';
import { sha256Hex } from '@/lib/receipt/canonical';
import { upsertEpd } from './store';
import { extractedMetadata, type GwpSplit } from './quality';

export const extractEpdSchema = z.object({
  product_name: z.string().min(1),
  manufacturer: z.string().nullable(),
  declared_unit: z.string().min(1),
  declared_unit_amount: z.number().positive(),
  density_kg_m3: z.number().positive().nullable(),
  valid_until: z.string().nullable(),
  document_code: z.string().nullable(),
  // #4 metadata. Optional so answers in the old shape (and stored raw_json) still parse.
  program_operator: z.string().nullish(),
  standard: z.string().nullish(),
  reference_year: z.number().int().nullish(),
  publication_date: z.string().nullish(),
  specificity: z.string().nullish(),
  stages: z.array(
    z.object({
      stage: z.enum(STAGES),
      gwp_total: z.number(),
      gwp_fossil: z.number().nullish(),
      gwp_biogenic: z.number().nullish(),
      gwp_luluc: z.number().nullish(),
      page: z.number().int().positive().nullable(),
    })
  ),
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
      program_operator: { type: ['string', 'null'], description: 'Program operator / EPD scheme that published it, e.g. IBU, EPD Norge, ITB, ZAG, EPDItaly, The International EPD System.' },
      standard: { type: ['string', 'null'], description: 'Core PCR standard as printed, e.g. "EN 15804:2012+A2:2019" or "EN 15804+A1".' },
      reference_year: { type: ['integer', 'null'], description: 'Reference year of the LCA data, if printed.' },
      publication_date: { type: ['string', 'null'], description: 'Date of issue / publication, ISO YYYY-MM-DD, if printed.' },
      specificity: {
        type: ['string', 'null'],
        description: 'specific: one manufacturer\'s product (or plant). average: average of several products, plants or manufacturers (industry/association EPD). generic: generic or default dataset. Null if not stated.',
      },
      stages: {
        type: 'array',
        description: 'Only modules with a printed GWP-total value. Use A1-A3 for the aggregated product stage. Omit modules marked ND/MND. For scenario variants pick none and omit the module.',
        items: {
          type: 'object',
          properties: {
            stage: { type: 'string', enum: [...STAGES] },
            gwp_total: { type: 'number' },
            gwp_fossil: { type: ['number', 'null'], description: 'GWP-fossil, only if printed (EN 15804+A2).' },
            gwp_biogenic: { type: ['number', 'null'], description: 'GWP-biogenic, only if printed (EN 15804+A2).' },
            gwp_luluc: { type: ['number', 'null'], description: 'GWP-luluc, only if printed (EN 15804+A2).' },
            page: { type: ['integer', 'null'], description: '1-based PDF page where the value is printed.' },
          },
          required: ['stage', 'gwp_total', 'gwp_fossil', 'gwp_biogenic', 'gwp_luluc', 'page'],
          additionalProperties: false,
        },
      },
    },
    required: [
      'product_name', 'manufacturer', 'declared_unit', 'declared_unit_amount', 'density_kg_m3', 'valid_until', 'document_code',
      'program_operator', 'standard', 'reference_year', 'publication_date', 'specificity', 'stages',
    ],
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
      text: 'Extract the EPD metadata and the GWP-total value of every declared life-cycle module, with GWP-fossil, GWP-biogenic and GWP-luluc where printed.',
    },
  });
}

/** Stores an extracted EPD as unconfirmed (source "pdf"); it is used only after the user confirms it. */
export async function saveExtractedEpd(ex: ExtractedEpd, pdf: Uint8Array, filename: string, teamId: number) {
  const stages: Partial<Record<Stage, number>> = {};
  const pages: Partial<Record<Stage, number | null>> = {};
  const split: Partial<Record<Stage, GwpSplit>> = {};
  for (const s of ex.stages) {
    if (stages[s.stage] !== undefined) continue;
    stages[s.stage] = s.gwp_total;
    pages[s.stage] = s.page;
    const part = { fossil: s.gwp_fossil ?? null, biogenic: s.gwp_biogenic ?? null, luluc: s.gwp_luluc ?? null };
    if (part.fossil !== null || part.biogenic !== null || part.luluc !== null) split[s.stage] = part;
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
      category: null,
      declaredUnit: normalizeUnit(ex.declared_unit) ?? ex.declared_unit,
      declaredUnitAmount: ex.declared_unit_amount,
      densityKgM3: ex.density_kg_m3,
      validUntil: ex.valid_until,
      sourceUrl: null,
      pdfPage: a1a3Page,
      documentCode: ex.document_code,
      qualityFlags: flags,
      ...extractedMetadata(ex, Object.keys(split).length > 0),
      rawJson: { filename, extracted: ex },
      teamId,
      confirmed: false,
    },
    stages,
    pages,
    split
  );
  return id;
}

