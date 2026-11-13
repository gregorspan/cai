import type { LineResult } from '@/lib/calc/engine';
import type { ProvenanceInfo } from './provenance';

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
