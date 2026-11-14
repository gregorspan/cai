/**
 * Key of the error-bar field for a variant: [below, above] offsets from the bar value (P5–P95).
 * Kept outside the 'use client' chart module so server components can build chart rows.
 */
export const rangeKey = (variant: string) => `${variant}__p5p95`;
