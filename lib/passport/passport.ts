import type { Stage } from '@/lib/calc/engine';
import { splitByShares } from '@/lib/calc/storeys';
import type { ReceiptPayload } from '@/lib/receipt/receipt';

/**
 * Carbon passport (issue #10): the GWP of each IFC element, written back into the model as
 * `Pset_CarbonArchitect`. Pure code only: the values are derived from a stored receipt payload,
 * so every number in the exported IFC traces back to that receipt (and its sha256).
 */

export const PASSPORT_PSET = 'Pset_CarbonArchitect';

export type PassportElement = {
  globalId: string;
  /** kg CO₂e, null when no linked line declares the stage(s) */
  gwpA1A3: number | null;
  /** kg CO₂e of every declared stage A1–C4 (D excluded) */
  gwpAC: number | null;
  /** kg CO₂e of module D, reported separately */
  gwpD: number | null;
  /** distinct EPD product names of the element's lines, "; "-joined */
  epdName: string;
  /** distinct "<source> <external id>" of those EPDs, "; "-joined */
  epdSource: string;
  /** distinct EPD source URLs, "; "-joined; null when no EPD has one */
  epdUrl: string | null;
  /** lowest match confidence of the element's lines (0–1) */
  matchConfidence: number;
  receiptSha256: string;
  calcVersion: string;
  /** receipt lines that contributed (one per BOQ row or layer) */
  lines: number;
};

export type ElementSize = { volumeM3: number | null; areaM2: number | null };

const positive = (x: number | null | undefined): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0;

/**
 * Share of a receipt line per linked element: by volume when every element has one, otherwise by
 * area, otherwise equally (same rule as the storey split, docs/DECISIONS.md 40).
 */
export function elementShares(globalIds: string[], sizes: Map<string, ElementSize>): number[] {
  if (globalIds.length <= 1) return globalIds.map(() => 1);
  const size = (g: string) => sizes.get(g);
  const weights = globalIds.every((g) => positive(size(g)?.volumeM3))
    ? globalIds.map((g) => size(g)!.volumeM3!)
    : globalIds.every((g) => positive(size(g)?.areaM2))
      ? globalIds.map((g) => size(g)!.areaM2!)
      : globalIds.map(() => 1);
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => w / total);
}

type Acc = {
  stages: Map<Stage, number>;
  names: string[];
  sources: string[];
  urls: string[];
  confidence: number;
  lines: number;
};

const pushUnique = (xs: string[], x: string | null | undefined) => {
  if (x && !xs.includes(x)) xs.push(x);
};

/**
 * Per-element GWP from a receipt. A receipt line with several GlobalIds is split by
 * `elementShares`; the parts sum back exactly to the line's kg. Elements are sorted by GlobalId.
 */
export function passportFromReceipt(
  payload: ReceiptPayload,
  receiptSha256: string,
  sizes: Map<string, ElementSize> = new Map()
): PassportElement[] {
  const acc = new Map<string, Acc>();
  for (const line of payload.lines) {
    const guids = [...new Set(line.ifc_global_ids)];
    if (!guids.length) continue;
    const shares = elementShares(guids, sizes);
    const parts = line.stages.map((s) => splitByShares(s.kg_co2e, shares));
    guids.forEach((g, i) => {
      const a = acc.get(g) ?? { stages: new Map(), names: [], sources: [], urls: [], confidence: Infinity, lines: 0 };
      line.stages.forEach((s, k) => a.stages.set(s.stage, (a.stages.get(s.stage) ?? 0) + parts[k][i]));
      pushUnique(a.names, line.epd.product_name);
      pushUnique(a.sources, `${line.epd.source} ${line.epd.external_id}`);
      pushUnique(a.urls, line.epd.source_url);
      a.confidence = Math.min(a.confidence, line.match.confidence);
      a.lines += 1;
      acc.set(g, a);
    });
  }
  const sumOf = (stages: Map<Stage, number>, pick: (s: Stage) => boolean) => {
    const xs = [...stages].filter(([s]) => pick(s)).map(([, v]) => v);
    return xs.length ? xs.reduce((a, b) => a + b, 0) : null;
  };
  return [...acc]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([globalId, a]) => ({
      globalId,
      gwpA1A3: a.stages.has('A1-A3') ? a.stages.get('A1-A3')! : null,
      gwpAC: sumOf(a.stages, (s) => s !== 'D'),
      gwpD: a.stages.has('D') ? a.stages.get('D')! : null,
      epdName: a.names.join('; '),
      epdSource: a.sources.join('; '),
      epdUrl: a.urls.length ? a.urls.join('; ') : null,
      matchConfidence: a.confidence,
      receiptSha256,
      calcVersion: payload.calc_version,
      lines: a.lines,
    }));
}

/** `<variant>_carbon.ifc`, with characters unsafe in a file name replaced by `_`. */
export function passportFilename(variantName: string): string {
  const base = variantName.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || 'variant';
  return `${base}_carbon.ifc`;
}
