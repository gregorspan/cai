/** Rounding happens only here (UI); stored and computed values keep full precision. */
export function fmtKg(n: number | null | undefined, digits = 0): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  return n.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}
export function fmtT(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  return (n / 1000).toLocaleString('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
}
export function fmtNum(n: number | null | undefined, digits = 3): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  return Number(n.toPrecision(digits + 2)).toLocaleString('en-US', { maximumFractionDigits: digits });
}
export const pct = (n: number) => `${n.toFixed(0)}%`;
