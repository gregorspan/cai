/**
 * Per-element carbon for the 3D heatmap (issue #9). Pure functions, no I/O.
 *
 * Every counted line item's stage values are split over the IFC elements it is linked to (the
 * BOQ GlobalId plus reverse links, as for storeys and receipts) by element volume, falling back to
 * area, then to element count. Each line's split sums back exactly to the line, so the elements
 * add up to the variant total of all counted lines that have an element in the model. Lines with
 * no element are reported as "not in model"; elements with no counted line are unmatched (grey).
 *
 * The biogenic toggle is applied by the engine before this step (`computeVariant(…,
 * { includeBiogenic })`), so the stage values passed in already follow it.
 */
import { TOTAL_STAGES, type LineResult, type Stage } from '@/lib/calc/engine';
import { elementsByLine, splitByShares, type StoreyElement, type WeightBasis } from '@/lib/calc/storeys';

/** A1–A3 only, or A–C as far as declared (module D is never part of it). */
export type StageSelection = 'a1a3' | 'ac';
/** kg CO₂e per element, or kg CO₂e per m³ of element volume. */
export type HeatMetric = 'total' | 'perM3';

export const A1A3_STAGES: readonly Stage[] = ['A1-A3'];
export const AC_STAGES: readonly Stage[] = TOTAL_STAGES;

export function stagesOf(sel: StageSelection): readonly Stage[] {
  return sel === 'a1a3' ? A1A3_STAGES : AC_STAGES;
}

export type HeatElementInput = StoreyElement & { ifcType: string; name: string | null; tag: string | null };

/** The element's share of one line: quantity × factor ← EPD, per stage. */
export type LedgerEntry = {
  lineItemId: number;
  rowIndex: number;
  materialText: string;
  description: string;
  /** share of the line attributed to this element (0..1) */
  share: number;
  basis: WeightBasis | null;
  /** number of model elements the line is split over */
  elementsOnLine: number;
  /** the element's part of the line quantity, in the BOQ unit */
  quantity: number;
  unit: string;
  /** BOQ unit → EPD declared unit */
  factor: number | null;
  conversionNote: string;
  epd: {
    productName: string;
    manufacturer: string | null;
    source: string;
    sourceUrl: string | null;
    documentCode: string | null;
    declaredUnit: string;
    declaredUnitAmount: number;
  } | null;
  /** the element's kg CO₂e per stage (biogenic toggle already applied) */
  stages: { stage: Stage; gwpPerDeclaredUnit: number | null; kgCo2e: number }[];
  /** per layer (layered lines only): material and EPD */
  layers: { index: number; material: string; epd: string | null }[] | null;
  included: boolean;
  exclusionReason: string | null;
  status: string;
  biogenicNote: string | null;
};

export type HeatElement = {
  globalId: string;
  ifcType: string;
  label: string;
  volumeM3: number | null;
  areaM2: number | null;
  /** kg CO₂e of the counted lines; null when no counted line is linked (grey) */
  a1a3: number | null;
  ac: number | null;
  entries: LedgerEntry[];
};

export type Attribution = {
  elements: HeatElement[];
  /** counted lines with at least one element in the model, summed over lines */
  attributed: { lines: number; a1a3: number; ac: number };
  /** counted lines without any element in the model */
  notInModel: { lines: number; a1a3: number; ac: number };
};

const positive = (x: number | null): x is number => x !== null && Number.isFinite(x) && x > 0;

/**
 * Share of a line per element. Same basis rule as storeys (decision 40): volume when every element
 * has one, otherwise area, otherwise equal.
 */
export function elementShares(elements: Pick<StoreyElement, 'volumeM3' | 'areaM2'>[]): { basis: WeightBasis | null; shares: number[] } {
  if (!elements.length) return { basis: null, shares: [] };
  const basis: WeightBasis = elements.every((e) => positive(e.volumeM3))
    ? 'volume'
    : elements.every((e) => positive(e.areaM2))
      ? 'area'
      : 'count';
  const w = elements.map((e) => (basis === 'volume' ? e.volumeM3! : basis === 'area' ? e.areaM2! : 1));
  const total = w.reduce((a, b) => a + b, 0);
  return { basis, shares: w.map((x) => x / total) };
}

const sumStages = (stages: { stage: Stage; kgCo2e: number }[], sel: readonly Stage[]) => {
  const hits = stages.filter((s) => sel.includes(s.stage));
  return hits.length ? hits.reduce((a, s) => a + s.kgCo2e, 0) : null;
};

export function attributeToElements(
  lines: LineResult[],
  lineRows: { id: number; ifcGlobalId: string | null }[],
  elements: HeatElementInput[]
): Attribution {
  const elementsOf = elementsByLine(lineRows, elements);
  const entriesOf = new Map<string, LedgerEntry[]>(elements.map((e) => [e.globalId, []]));
  const attributed = { lines: 0, a1a3: 0, ac: 0 };
  const notInModel = { lines: 0, a1a3: 0, ac: 0 };

  for (const l of lines) {
    const els = elementsOf.get(l.lineItemId) ?? [];
    const a1a3 = l.included ? (sumStages(l.stages, A1A3_STAGES) ?? 0) : 0;
    const ac = l.included ? (sumStages(l.stages, AC_STAGES) ?? 0) : 0;
    if (l.included) {
      const bucket = els.length ? attributed : notInModel;
      bucket.lines += 1;
      bucket.a1a3 += a1a3;
      bucket.ac += ac;
    }
    if (!els.length) continue;

    const { basis, shares } = elementShares(els);
    // Split every stage so each element's parts add back to the line exactly.
    const stageParts = l.included ? l.stages.map((s) => ({ s, parts: splitByShares(s.kgCo2e, shares) })) : [];
    const qtyParts = splitByShares(l.quantity, shares);
    els.forEach((e, i) => {
      entriesOf.get(e.globalId)?.push({
        lineItemId: l.lineItemId,
        rowIndex: l.rowIndex,
        materialText: l.materialText,
        description: l.description,
        share: shares[i],
        basis,
        elementsOnLine: els.length,
        quantity: qtyParts[i],
        unit: l.unit,
        factor: l.conversion.factor,
        conversionNote: l.conversion.note,
        epd: l.epd
          ? {
              productName: l.epd.productName,
              manufacturer: l.epd.manufacturer ?? null,
              source: l.epd.source,
              sourceUrl: l.epd.sourceUrl ?? null,
              documentCode: l.epd.documentCode ?? null,
              declaredUnit: l.epd.declaredUnit,
              declaredUnitAmount: l.epd.declaredUnitAmount,
            }
          : null,
        stages: stageParts.map(({ s, parts }) => ({
          stage: s.stage,
          // A layered line has one factor per layer; the line itself carries none.
          gwpPerDeclaredUnit: l.layers ? null : s.gwpPerDeclaredUnit,
          kgCo2e: parts[i],
        })),
        layers: l.layers ? l.layers.map((p) => ({ index: p.layerIndex, material: p.materialText, epd: p.epd?.productName ?? null })) : null,
        included: l.included,
        exclusionReason: l.exclusionReason,
        status: l.effectiveStatus,
        biogenicNote: l.biogenicNote,
      });
    });
  }

  const out: HeatElement[] = elements.map((e) => {
    const entries = (entriesOf.get(e.globalId) ?? []).sort((a, b) => a.rowIndex - b.rowIndex);
    const counted = entries.filter((x) => x.included);
    const total = (sel: readonly Stage[]) => {
      if (!counted.length) return null;
      return counted.reduce((a, x) => a + (sumStages(x.stages, sel) ?? 0), 0);
    };
    return {
      globalId: e.globalId,
      ifcType: e.ifcType,
      label: [e.tag, e.name].filter(Boolean).join(' · ') || e.ifcType,
      volumeM3: e.volumeM3,
      areaM2: e.areaM2,
      a1a3: total(A1A3_STAGES),
      ac: total(AC_STAGES),
      entries,
    };
  });
  return { elements: out, attributed, notInModel };
}

/**
 * The value an element is coloured by: kg CO₂e for the selected stages, or per m³ of the
 * element's volume. Null (grey) when no counted line is linked, or per m³ without a volume.
 */
export function heatValue(el: Pick<HeatElement, 'a1a3' | 'ac' | 'volumeM3'>, sel: StageSelection, metric: HeatMetric): number | null {
  const kg = sel === 'a1a3' ? el.a1a3 : el.ac;
  if (kg === null) return null;
  if (metric === 'total') return kg;
  return positive(el.volumeM3) ? kg / el.volumeM3 : null;
}

/** Why an element is grey, or null when it has a value. */
export function greyReason(el: Pick<HeatElement, 'a1a3' | 'ac' | 'volumeM3' | 'entries'>, sel: StageSelection, metric: HeatMetric): string | null {
  if (heatValue(el, sel, metric) !== null) return null;
  if (!el.entries.length) return 'not linked to a line of the bill of quantities';
  if (!el.entries.some((x) => x.included)) return 'no counted line (match missing or needs review)';
  return 'no volume in the model, so no value per m³';
}
