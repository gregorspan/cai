/** Token-overlap similarity for material names (normalized lowercase, numbers and units stripped). */

const UNIT_TOKENS = new Set(['m', 'm2', 'm3', 'mm', 'cm', 'kg', 't', 'kos', 'kom', 'pcs']);

export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function tokens(s: string): string[] {
  return normalizeText(s)
    .split(' ')
    .filter((t) => t.length > 1 && !/\d/.test(t) && !UNIT_TOKENS.has(t));
}

/** Overlap coefficient |A∩B| / min(|A|,|B|) in [0,1]. */
export function tokenOverlap(a: string, b: string): number {
  const A = new Set(tokens(a));
  const B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const t of A) if (B.has(t)) n++;
  return n / Math.min(A.size, B.size);
}

export const LINK_THRESHOLD = 0.5;
