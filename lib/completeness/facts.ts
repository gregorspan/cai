import { buildUpText, looksLikeBuildUp } from '@/lib/layers/layers';
import type { ElementFact, LineFact } from './detect';

type LineRow = { id: number; ifcGlobalId: string | null; materialText: string; description: string; unit: string };
type LayerRow = { lineItemId: number; confirmed: boolean };
type ElementRow = { globalId: string; ifcType: string; tag: string | null; name: string | null; materialNames: string[]; volumeM3: number | null; areaM2: number | null; lineItemId: number | null };

/** Facts about the import that the engine result does not carry. Pure. */
export function buildFacts(lineRows: LineRow[], layerRows: LayerRow[], elementRows: ElementRow[] | null): { lineFacts: LineFact[]; elements: ElementFact[] | null } {
  const lineFacts: LineFact[] = lineRows.map((l) => {
    const ls = layerRows.filter((x) => x.lineItemId === l.id);
    const hasConfirmed = ls.some((x) => x.confirmed);
    return {
      lineItemId: l.id,
      ifcGlobalId: l.ifcGlobalId,
      // Only rows that could be split (m²/m³) and are not yet calculated per layer.
      buildUp: !hasConfirmed && (l.unit === 'm2' || l.unit === 'm3') && looksLikeBuildUp(buildUpText(l)),
      proposedLayers: hasConfirmed ? 0 : ls.length,
    };
  });
  if (!elementRows || !elementRows.length) return { lineFacts, elements: null };
  const byGuid = new Map<string, number[]>();
  for (const l of lineRows) if (l.ifcGlobalId) byGuid.set(l.ifcGlobalId, [...(byGuid.get(l.ifcGlobalId) ?? []), l.id]);
  const elements: ElementFact[] = elementRows.map((e) => {
    const ids = new Set(byGuid.get(e.globalId) ?? []);
    if (e.lineItemId !== null) ids.add(e.lineItemId);
    return {
      globalId: e.globalId,
      ifcType: e.ifcType,
      label: [e.tag, e.name].filter(Boolean).join(' · ') || e.ifcType,
      materialNames: e.materialNames,
      volumeM3: e.volumeM3,
      areaM2: e.areaM2,
      lineItemIds: [...ids],
    };
  });
  return { lineFacts, elements };
}
