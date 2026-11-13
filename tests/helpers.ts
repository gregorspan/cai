import { readFileSync } from 'node:fs';
import { parseBoq } from '@/lib/import/boq';
import { normalizeQuarryProduct } from '@/lib/quarry/normalize';
import type { EngineEpd, EngineLine } from '@/lib/calc/engine';

export function fixtureEpd(productId: number): EngineEpd {
  const raw = JSON.parse(JSON.parse(readFileSync(`data/fixtures/quarry/get_product_${productId}.json`, 'utf8')).content[0].text);
  const n = normalizeQuarryProduct(raw)!;
  return { ...n.epd, stages: n.stages };
}

/**
 * Concrete variant with the materials that have real Quarry fixtures confirmed.
 * Material → fixture product: concrete 2432, rebar 1327, EPS 298, cement screed 6421.
 */
export async function concreteVariantLines(): Promise<EngineLine[]> {
  const boq = await parseBoq(readFileSync('data/hackathon/popis_Stavba_M_A_beton.xlsx'));
  const map: Record<string, number> = {
    'Armirani beton C25/30': 2432,
    'Armaturno jeklo B500B': 1327,
    'Toplotna izolacija EPS': 298,
    'Cementni estrih': 6421,
  };
  const epds = Object.fromEntries(Object.entries(map).map(([k, id]) => [k, fixtureEpd(id)]));
  return boq.items.map((it, i) => ({
    lineItemId: i + 1,
    rowIndex: it.rowIndex,
    description: it.description,
    materialText: it.materialText,
    elementType: it.elementType,
    quantity: it.quantity,
    unit: it.unit,
    thicknessM: it.thicknessM,
    densityKgM3: it.densityKgM3,
    match: epds[it.materialText]
      ? { status: 'confirmed' as const, confidence: 1, epd: epds[it.materialText] }
      : { status: 'no_match' as const, confidence: 0, epd: null },
  }));
}
