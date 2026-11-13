import { z } from 'zod';
import { CALC_VERSION, STAGES, type VariantResult } from '@/lib/calc/engine';
import { CANONICAL_UNITS } from '@/lib/calc/units';

export const RECEIPT_SCHEMA = 'carbonproof.receipt/1';

const stageEnum = z.enum(STAGES);

export const receiptLineSchema = z.object({
  line_item: z.object({
    row_index: z.number().int(),
    code: z.string().nullable().optional(),
    description: z.string(),
    material_text: z.string().optional(),
    quantity: z.number(),
    unit: z.enum(CANONICAL_UNITS),
    thickness_m: z.number().nullable().optional(),
    density_kg_m3: z.number().nullable().optional(),
  }),
  ifc_global_ids: z.array(z.string()),
  epd: z.object({
    source: z.string(),
    external_id: z.string(),
    product_name: z.string(),
    manufacturer: z.string().nullable().optional(),
    document_code: z.string().nullable().optional(),
    declared_unit: z.string(),
    declared_unit_amount: z.number(),
    density_kg_m3: z.number().nullable(),
    valid_until: z.string().nullable(),
    source_url: z.string().nullable(),
    pdf_page: z.number().nullable(),
    quality_flags: z.array(z.string()).optional(),
  }),
  conversion: z.object({ factor: z.number(), note: z.string() }),
  stages: z.array(
    z.object({ stage: stageEnum, gwp_per_declared_unit: z.number(), kg_co2e: z.number() })
  ),
  match: z.object({ status: z.string(), confidence: z.number() }),
});

export const receiptPayloadSchema = z.object({
  schema: z.literal(RECEIPT_SCHEMA),
  calc_version: z.string(),
  generated_at: z.string(),
  signed: z.boolean().optional(),
  signature_note: z.string().optional(),
  stage_scope: z.enum(['all', 'A1-A3']).optional(),
  project: z.object({ name: z.string(), gfa_m2: z.number().nullable() }),
  variant: z.object({
    name: z.string(),
    boq_filename: z.string().nullable(),
    ifc_filename: z.string().nullable(),
  }),
  lines: z.array(receiptLineSchema),
  totals: z.object({
    'A1-A3': z.number(),
    'A-C_declared': z.number(),
    D: z.number(),
    per_m2: z.number().nullable(),
    per_m2_basis: z.string().optional(),
  }),
  excluded_lines: z.array(z.object({ row_index: z.number().int(), reason: z.string() })),
});
export type ReceiptPayload = z.infer<typeof receiptPayloadSchema>;
export type ReceiptLine = z.infer<typeof receiptLineSchema>;

export const receiptEnvelopeSchema = z.object({
  receipt_id: z.number().int().nullable().optional(),
  payload: receiptPayloadSchema,
  sha256: z.string(),
  hmac: z.string().nullable(),
});
export type ReceiptEnvelope = z.infer<typeof receiptEnvelopeSchema>;

export type ReceiptMeta = {
  generatedAt: string;
  signed: boolean;
  /** free plan: only A1-A3 is reported */
  stageScope?: 'all' | 'A1-A3';
  project: { name: string; gfaM2: number | null };
  variant: { name: string; boqFilename: string | null; ifcFilename: string | null };
  /** lineItemId → extra line-item data not carried by the engine */
  lineExtras: Map<number, { code: string | null; ifcGlobalIds: string[] }>;
};

export function buildReceiptPayload(result: VariantResult, meta: ReceiptMeta): ReceiptPayload {
  const lines: ReceiptLine[] = result.lines
    .filter((l) => l.included && l.epd && l.conversion.ok)
    .map((l) => {
      const extra = meta.lineExtras.get(l.lineItemId);
      const epd = l.epd!;
      return {
        line_item: {
          row_index: l.rowIndex,
          code: extra?.code ?? null,
          description: l.description,
          material_text: l.materialText,
          quantity: l.quantity,
          unit: l.unit,
          thickness_m: l.thicknessM,
          density_kg_m3: l.densityKgM3,
        },
        ifc_global_ids: extra?.ifcGlobalIds ?? [],
        epd: {
          source: epd.source,
          external_id: epd.externalId,
          product_name: epd.productName,
          manufacturer: epd.manufacturer ?? null,
          document_code: epd.documentCode ?? null,
          declared_unit: epd.declaredUnit,
          declared_unit_amount: epd.declaredUnitAmount,
          density_kg_m3: epd.densityKgM3,
          valid_until: epd.validUntil ?? null,
          source_url: epd.sourceUrl ?? null,
          pdf_page: epd.pdfPage ?? null,
          quality_flags: epd.qualityFlags ?? [],
        },
        conversion: { factor: l.conversion.factor!, note: l.conversion.note },
        stages: l.stages.map((s) => ({
          stage: s.stage,
          gwp_per_declared_unit: s.gwpPerDeclaredUnit,
          kg_co2e: s.kgCo2e,
        })),
        match: { status: l.effectiveStatus, confidence: l.confidence },
      };
    });

  return {
    schema: RECEIPT_SCHEMA,
    calc_version: CALC_VERSION,
    generated_at: meta.generatedAt,
    signed: meta.signed,
    stage_scope: meta.stageScope ?? 'all',
    ...(meta.signed ? {} : { signature_note: 'unsigned – free plan' }),
    project: { name: meta.project.name, gfa_m2: meta.project.gfaM2 },
    variant: {
      name: meta.variant.name,
      boq_filename: meta.variant.boqFilename,
      ifc_filename: meta.variant.ifcFilename,
    },
    lines,
    totals: {
      'A1-A3': result.totals['A1-A3'],
      'A-C_declared': result.totals['A-C_declared'],
      D: result.totals.D,
      per_m2: result.totals.perM2A1A3,
      per_m2_basis: 'A1-A3',
    },
    excluded_lines: result.excluded.map((e) => ({ row_index: e.rowIndex, reason: e.reason })),
  };
}
