/** Pure greedy swap selection for the optimizer. */

export type SwapOption = {
  groupKey: string; // material group (all lines of one material are swapped together)
  materialText: string;
  lineItemIds: number[];
  /** group kg CO2e with the current EPD, on `basis` */
  currentKg: number;
  current: { externalId: string; productName: string; source: string; manufacturer?: string | null; country?: string | null } | null;
  alternative: {
    externalId: string;
    productName: string;
    source: string;
    quarryProductId: number | null;
    reason: string;
    manufacturer?: string | null;
    /** uppercase ISO alpha-2 */
    country?: string | null;
    validUntil?: string | null;
    validDaysLeft?: number | null;
    validityLabel?: string;
  };
  /** group kg CO2e with the alternative EPD, on `basis` */
  alternativeKg: number;
  /** A1-A3, or A1-A3+A4 when both EPDs declare transport (lib/optimize/filters.ts compareSwap) */
  basis?: 'A1-A3' | 'A1-A3+A4';
  basisNote?: string;
  costDeltaEur: number | null; // null = price missing
  missingPrices: string[];
};

export type SelectedSwap = SwapOption & { savedKg: number; pctOfTotal: number };

export function selectSwaps(options: SwapOption[], totalKg: number, targetPct: number) {
  const target = (totalKg * targetPct) / 100;
  // Best alternative per material group.
  const bestPerGroup = new Map<string, SwapOption>();
  for (const o of options) {
    const saved = o.currentKg - o.alternativeKg;
    if (!(saved > 0)) continue;
    const cur = bestPerGroup.get(o.groupKey);
    if (!cur || saved > cur.currentKg - cur.alternativeKg || (saved === cur.currentKg - cur.alternativeKg && o.alternative.externalId < cur.alternative.externalId)) {
      bestPerGroup.set(o.groupKey, o);
    }
  }
  const ranked = [...bestPerGroup.values()]
    .map((o) => ({ ...o, savedKg: o.currentKg - o.alternativeKg, pctOfTotal: totalKg > 0 ? ((o.currentKg - o.alternativeKg) / totalKg) * 100 : 0 }))
    .sort((a, b) => b.savedKg - a.savedKg || a.groupKey.localeCompare(b.groupKey));

  const chosen: SelectedSwap[] = [];
  let saved = 0;
  for (const o of ranked) {
    if (saved >= target && chosen.length > 0) break;
    chosen.push(o);
    saved += o.savedKg;
  }
  return {
    swaps: chosen,
    otherOptions: ranked.slice(chosen.length),
    savedKg: saved,
    achievedPct: totalKg > 0 ? (saved / totalKg) * 100 : 0,
    targetReached: saved >= target,
    targetKg: target,
  };
}
