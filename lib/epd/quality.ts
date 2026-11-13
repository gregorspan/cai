/**
 * EPD metadata vocabularies and data-quality warnings (#4).
 * Pure functions, no imports: used by every normalizer (Quarry, PDF extraction, soda4LCA), by
 * lib/db/schema.ts (drizzle-kit loads it without path aliases) and by the UI.
 * Warnings are display-only: they never change a calculation, quality_flags or a receipt.
 */

export const EN15804_STANDARDS = ['EN 15804+A1', 'EN 15804+A2'] as const;
export type En15804Standard = (typeof EN15804_STANDARDS)[number];

export const EPD_SPECIFICITIES = ['specific', 'average', 'generic'] as const;
export type EpdSpecificity = (typeof EPD_SPECIFICITIES)[number];

/** GWP-total split into its EN 15804+A2 parts, per declared unit. Null = not declared. */
export type GwpSplit = { fossil: number | null; biogenic: number | null; luluc: number | null };

/**
 * Reads the EN 15804 amendment from free text such as "EN 15804:2012+A2:2019/AC:2021",
 * "EN 15804+A1", "DIN EN 15804:2012-04+A1:2013" or "A2". Null when it cannot be told.
 */
export function parseEn15804(text: string | null | undefined): En15804Standard | null {
  if (!text) return null;
  const t = text.toUpperCase().replace(/\s+/g, '');
  const a = t.match(/15804[:\d\-/]*\+?A([12])(?!\d)|^\+?A([12])$/);
  const n = a ? a[1] ?? a[2] : null;
  if (n === '1') return 'EN 15804+A1';
  if (n === '2') return 'EN 15804+A2';
  return null;
}

/** Maps Quarry/registry source ids and free-text operator names to a short program operator label. */
const OPERATORS: [RegExp, string][] = [
  [/^ibu$|institut bauen und umwelt/i, 'IBU'],
  [/^epd[_\s-]?norge$|epd[-\s]norge|næringslivets/i, 'EPD Norge'],
  [/^itb$|instytut techniki budowlanej/i, 'ITB'],
  [/^zag$|zavod za gradbeni|slovenian national building/i, 'ZAG'],
  [/^kiwa$|kiwa[-\s]?(ecobility|ee)/i, 'Kiwa-Ecobility Experts'],
  [/^epd[_\s-]?italy$|epditaly/i, 'EPDItaly'],
  [/^environdec$|international epd/i, 'The International EPD System'],
  [/^bre$|bre global/i, 'BRE Global'],
  [/^epd[_\s-]?danmark$/i, 'EPD Danmark'],
  [/^inies$/i, 'INIES'],
];

export function programOperatorLabel(idOrName: string | null | undefined): string | null {
  const v = idOrName?.trim();
  if (!v) return null;
  for (const [re, label] of OPERATORS) if (re.test(v)) return label;
  return v;
}

const ISO_DATE = /^(\d{4}-\d{2}-\d{2})/;

/** ISO date (YYYY-MM-DD) of `d`, in UTC. */
export function isoDay(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

/** True when `validUntil` (ISO date) is before `today`. Unparseable or missing dates are not "expired". */
export function isExpired(validUntil: string | null | undefined, today: string): boolean {
  const m = validUntil?.trim().match(ISO_DATE);
  return !!m && m[1] < today;
}

export type DataQualityCode = 'en15804_a1' | 'expired' | 'generic';
export type DataQualityWarning = { code: DataQualityCode; label: string; message: string };

/** Short badge label and hover text per warning code (also used for summaries that carry only codes). */
export const DATA_QUALITY_TEXT: Record<DataQualityCode, { label: string; message: string }> = {
  en15804_a1: {
    label: 'EN 15804+A1',
    message: 'Declared under EN 15804+A1: GWP is not split into fossil, biogenic and land use. Prefer an +A2 EPD.',
  },
  expired: { label: 'expired', message: 'The EPD is past its validity date. Consider a newer one.' },
  generic: {
    label: 'generic values',
    message: "Values are an average or generic dataset, not a specific manufacturer's product.",
  },
};

export type DataQualityInput = {
  source?: string | null;
  standard?: string | null;
  validUntil?: string | null;
  specificity?: string | null;
  qualityFlags?: readonly string[] | null;
};

/** Normalizer flags that already mean "not this manufacturer's product" (rows stored before #4 have no specificity). */
const GENERIC_FLAGS = ['link_average', 'link_reference_product', 'generic_dataset'];

export function isGeneric(e: DataQualityInput): boolean {
  if (e.specificity === 'average' || e.specificity === 'generic') return true;
  if (e.specificity === 'specific') return false;
  if (e.source === 'fallback') return true;
  return (e.qualityFlags ?? []).some((f) => GENERIC_FLAGS.includes(f));
}

/**
 * Data-quality warnings for one EPD (any normalizer's output or a stored row), in a fixed order:
 * EN 15804+A1 (no GWP split), expired (valid_until before `today`), generic rather than product-specific.
 */
export function epdDataQuality(e: DataQualityInput, today: string = isoDay()): DataQualityWarning[] {
  const codes: DataQualityCode[] = [];
  if (parseEn15804(e.standard) === 'EN 15804+A1' || (!e.standard && (e.qualityFlags ?? []).includes('en15804_a1'))) codes.push('en15804_a1');
  if (isExpired(e.validUntil, today) || (!e.validUntil && (e.qualityFlags ?? []).includes('expired'))) codes.push('expired');
  if (isGeneric(e)) codes.push('generic');
  return codes.map((code) => ({ code, ...DATA_QUALITY_TEXT[code] }));
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Plain-code normalisation of the metadata `extract_epd` copied from a PDF: program operator label,
 * EN 15804 amendment (a printed GWP split only exists under +A2), plausible year, ISO date, known specificity.
 */
export function extractedMetadata(
  ex: {
    document_code: string | null;
    program_operator?: string | null;
    standard?: string | null;
    reference_year?: number | null;
    publication_date?: string | null;
    specificity?: string | null;
  },
  hasSplit: boolean
) {
  const year = ex.reference_year ?? null;
  const published = ex.publication_date?.trim() ?? null;
  return {
    scheme: programOperatorLabel(ex.program_operator),
    epdNumber: ex.document_code,
    standard: parseEn15804(ex.standard) ?? (hasSplit ? ('EN 15804+A2' as const) : null),
    referenceYear: year !== null && Number.isInteger(year) && year >= 1990 && year <= 2100 ? year : null,
    publicationDate: published && ISO_DAY.test(published) ? published : null,
    specificity: EPD_SPECIFICITIES.find((x) => x === ex.specificity?.trim().toLowerCase()) ?? null,
  };
}
