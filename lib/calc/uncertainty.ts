/**
 * Uncertainty ranges for the Monte Carlo simulation (#8). This file is the one place the
 * defaults live; /dashboard/uncertainty edits an override that is merged onto them.
 * Every value is a half-width as a fraction: 0.1 means the input is drawn from a triangular
 * distribution between −10 % and +10 % around the stated value (mode = the stated value).
 * No server-only imports: the settings form uses this module client-side.
 */
import { z } from 'zod';
import { QUANTITY_SOURCES, type QuantitySource } from '../import/quantity-source';

/** How specific an EPD's values are, judged from its data-quality flags (lib/epd/quality.ts). */
export const EPD_QUALITY_CLASSES = ['product_specific', 'industry_average', 'generic'] as const;
export type EpdQualityClass = (typeof EPD_QUALITY_CLASSES)[number];

export const EPD_QUALITY_LABEL: Record<EpdQualityClass, string> = {
  product_specific: 'Product-specific EPD',
  industry_average: 'Industry-average EPD',
  generic: 'Generic or representative dataset',
};

export type UncertaintySettings = {
  /** quantity half-width per quantity source (#18) */
  quantity: Record<QuantitySource, number>;
  /** EPD stage-value half-width per data-quality class (#4) */
  epd: Record<EpdQualityClass, number>;
  /** half-width for conversion factors: density and thickness */
  conversion: number;
};

export const DEFAULT_UNCERTAINTY: UncertaintySettings = {
  quantity: { ifc: 0.05, excel: 0.1, manual: 0.1, delivery_note: 0.05, invoice: 0.05 },
  epd: { product_specific: 0.1, industry_average: 0.2, generic: 0.3 },
  conversion: 0.05,
};

/** Every range set to zero: the simulation then returns the deterministic total on every run. */
export const ZERO_UNCERTAINTY: UncertaintySettings = {
  quantity: { ifc: 0, excel: 0, manual: 0, delivery_note: 0, invoice: 0 },
  epd: { product_specific: 0, industry_average: 0, generic: 0 },
  conversion: 0,
};

/** Number of runs and the seed used when nothing else is asked for. */
export const MONTE_CARLO_RUNS = 5000;
export const MONTE_CARLO_SEED = 1;

/** Half-widths must keep every draw positive, so they stay below 100 %. */
export const MAX_HALF_WIDTH = 0.95;

const halfWidth = z.number().min(0).max(MAX_HALF_WIDTH);

/** Partial override as stored by the settings page; missing keys fall back to the defaults. */
export const uncertaintyOverrideSchema = z.object({
  quantity: z.object(Object.fromEntries(QUANTITY_SOURCES.map((s) => [s, halfWidth.optional()])) as Record<QuantitySource, z.ZodOptional<typeof halfWidth>>).partial().optional(),
  epd: z.object(Object.fromEntries(EPD_QUALITY_CLASSES.map((c) => [c, halfWidth.optional()])) as Record<EpdQualityClass, z.ZodOptional<typeof halfWidth>>).partial().optional(),
  conversion: halfWidth.optional(),
});
export type UncertaintyOverride = z.infer<typeof uncertaintyOverrideSchema>;

const defined = <T extends object>(o: T | undefined) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined));

/** Defaults with a (validated) override merged on top. Invalid input gives the defaults. */
export function resolveUncertainty(override: unknown): UncertaintySettings {
  const parsed = uncertaintyOverrideSchema.safeParse(override ?? {});
  if (!parsed.success) return DEFAULT_UNCERTAINTY;
  const o = parsed.data;
  return {
    quantity: { ...DEFAULT_UNCERTAINTY.quantity, ...defined(o.quantity) },
    epd: { ...DEFAULT_UNCERTAINTY.epd, ...defined(o.epd) },
    conversion: o.conversion ?? DEFAULT_UNCERTAINTY.conversion,
  };
}

/**
 * Quality class from the EPD's flags: `generic_dataset` / `representative_dataset` → generic,
 * `link_average` (Quarry average link) → industry average, anything else → product-specific.
 */
export function epdQualityClass(flags: readonly string[] | null | undefined): EpdQualityClass {
  const f = flags ?? [];
  if (f.includes('generic_dataset') || f.includes('representative_dataset')) return 'generic';
  if (f.includes('link_average')) return 'industry_average';
  return 'product_specific';
}

/** Quantity half-width for a source; a line without a known source gets the Excel range. */
export function quantityHalfWidth(source: QuantitySource | null | undefined, s: UncertaintySettings): number {
  return source ? s.quantity[source] : s.quantity.excel;
}

/** Cookie that holds the override (per browser); see docs/DECISIONS.md. */
export const UNCERTAINTY_COOKIE = 'cai_uncertainty';

/** Settings from the cookie value (JSON override); a missing or unreadable cookie gives the defaults. */
export function uncertaintyFromCookie(value: string | null | undefined): UncertaintySettings {
  if (!value) return DEFAULT_UNCERTAINTY;
  try {
    return resolveUncertainty(JSON.parse(value));
  } catch {
    return DEFAULT_UNCERTAINTY;
  }
}
