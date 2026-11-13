/**
 * Groups dropped files into variants: each bill of quantities (.xlsx/.xls) is paired with the
 * IFC model whose filename is most similar. Pure, so it runs in the browser and in tests.
 */
export type PairInput = { name: string };
export type PlannedVariant<F extends PairInput> = { name: string; boq: F; ifc: F | null };

const NOISE = new Set(['popis', 'boq', 'bill', 'of', 'quantities', 'quantity', 'model', 'ifc', 'xlsx', 'xls', 'export', 'final', 'v']);

export function tokens(filename: string): string[] {
  return filename
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t && !NOISE.has(t));
}

/** "popis_Stavba_M_A_beton.xlsx" → "Stavba M A beton" */
export function variantNameFromFile(filename: string): string {
  const base = filename.replace(/\.[^.]+$/, '');
  const parts = base.split(/[_\s-]+/).filter((p) => p && !NOISE.has(p.toLowerCase()));
  return (parts.join(' ') || base).slice(0, 200);
}

function overlap(a: string[], b: string[]): number {
  const sb = new Set(b);
  const shared = a.filter((t) => sb.has(t)).length;
  return shared / Math.max(a.length, b.length, 1);
}

export function planVariants<F extends PairInput>(files: F[]): { variants: PlannedVariant<F>[]; unpairedIfc: F[]; ignored: F[] } {
  const boqs = files.filter((f) => /\.xlsx?$/i.test(f.name));
  const ifcs = files.filter((f) => /\.ifc$/i.test(f.name));
  const ignored = files.filter((f) => !boqs.includes(f) && !ifcs.includes(f));

  // Greedy: best-scoring pairs first, each file used once.
  const scored = boqs.flatMap((b) => ifcs.map((i) => ({ b, i, s: overlap(tokens(b.name), tokens(i.name)) })));
  scored.sort((x, y) => y.s - x.s);
  const pairOf = new Map<F, F>();
  const usedIfc = new Set<F>();
  for (const { b, i, s } of scored) {
    if (s <= 0.5 || pairOf.has(b) || usedIfc.has(i)) continue;
    pairOf.set(b, i);
    usedIfc.add(i);
  }
  // One BOQ and one IFC with unrelated names: still obviously a pair.
  if (boqs.length === 1 && ifcs.length === 1 && !pairOf.size) {
    pairOf.set(boqs[0], ifcs[0]);
    usedIfc.add(ifcs[0]);
  }
  return {
    variants: boqs.map((b) => ({ name: variantNameFromFile(b.name), boq: b, ifc: pairOf.get(b) ?? null })),
    unpairedIfc: ifcs.filter((i) => !usedIfc.has(i)),
    ignored,
  };
}
