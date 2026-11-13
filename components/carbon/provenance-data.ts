import type { LineResult } from '@/lib/calc/engine';
import type { ProvenanceInfo } from './provenance';
import type { QuantitySource } from '@/lib/import/quantity-source';

export function a1a3Provenance(l: LineResult): ProvenanceInfo | null {
  const s = l.stages.find((x) => x.stage === 'A1-A3');
  if (!s || !l.epd || l.conversion.factor === null) return null;
  return {
    quantity: l.quantity,
    unit: l.unit,
    factor: l.conversion.factor,
    conversionNote: l.conversion.note,
    gwp: s.gwpPerDeclaredUnit,
    declaredUnit: l.epd.declaredUnit,
    declaredUnitAmount: l.epd.declaredUnitAmount,
    stage: 'A1-A3',
    epdName: l.epd.productName,
    documentCode: l.epd.documentCode,
    sourceUrl: l.epd.sourceUrl,
    page: l.epd.pdfPage,
  };
}

/** Adds the line item's quantity source to the evidence shown on hover. Display only. */
export function withQuantitySource(info: ProvenanceInfo | null, source: QuantitySource | null | undefined): ProvenanceInfo | null {
  return info ? { ...info, quantitySource: source ?? null } : null;
}
