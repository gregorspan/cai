/**
 * Sustainability inputs (#47, #57–#63): what the user enters on top of the model and the LCA.
 * Stored as JSON on `projects.sustainability` and `variants.sustainability`. Every value is
 * optional: a value that was not entered stays absent and is reported as missing, never as zero.
 */
import { z } from 'zod';

export type Val = number | string | boolean | null;

const key = z.string().min(1).max(80);
const text = z.string().max(2000);
const val = z.union([z.number().finite(), text, z.boolean(), z.null()]);

export const CONNECTIONS = ['dry', 'mechanical', 'chemical', 'cast'] as const;
export type Connection = (typeof CONNECTIONS)[number];
export const EOL_ROUTES = ['reuse', 'recycling', 'recovery', 'landfill'] as const;
export type EolRoute = (typeof EOL_ROUTES)[number];

/** Circularity data of one material (keyed by material text). Each value says where it comes from. */
export const materialCircSchema = z.object({
  recycledPct: z.number().min(0).max(100).nullable().optional(),
  reusable: z.boolean().nullable().optional(),
  recyclable: z.boolean().nullable().optional(),
  eol: z.enum(EOL_ROUTES).nullable().optional(),
  connection: z.enum(CONNECTIONS).nullable().optional(),
  /** Low-emission label (e.g. EMICODE EC1, M1, Blue Angel) for indoor materials (#60) */
  emissionLabel: z.string().max(120).nullable().optional(),
  /** 'documented' = from an EPD, declaration or product sheet; 'assumption' = the user's estimate */
  origin: z.enum(['documented', 'assumption']).nullable().optional(),
  source: z.string().max(300).nullable().optional(),
});
export type MaterialCirc = z.infer<typeof materialCircSchema>;

export const FLOWS = ['horizontal', 'up', 'down'] as const;
export type HeatFlow = (typeof FLOWS)[number];

export const assemblySchema = z.object({
  key: z.string().min(1).max(40),
  name: z.string().min(1).max(120),
  flow: z.enum(FLOWS),
  /** Build-up this assembly replaces (before/after comparison) */
  replaces: z.string().max(200).nullable().optional(),
  layers: z
    .array(
      z.object({
        material: z.string().min(1).max(200),
        thicknessM: z.number().positive().max(5),
        lambda: z.number().positive().max(500).nullable(),
        source: z.string().max(300).nullable().optional(),
      }),
    )
    .min(1)
    .max(20),
});
export type AssemblyInput = z.infer<typeof assemblySchema>;

const likert = z.number().min(1).max(5).nullable().optional();
/** Aggregated occupant survey (no personal data): number of respondents and mean scores 1–5. */
export const feedbackSchema = z.object({
  respondents: z.number().int().min(1).max(100000),
  thermal: likert,
  air: likert,
  light: likert,
  acoustic: likert,
  overall: likert,
  date: z.string().max(20).nullable().optional(),
});
export type Feedback = z.infer<typeof feedbackSchema>;

export const NEB_VALUES = ['sustainable', 'beautiful', 'together'] as const;
export type NebValue = (typeof NEB_VALUES)[number];
export const decisionSchema = z.object({
  id: z.string().min(1).max(40),
  value: z.enum(NEB_VALUES),
  text: z.string().min(1).max(1000),
  date: z.string().max(20),
});
export type Decision = z.infer<typeof decisionSchema>;

export const variantInputsSchema = z.object({
  values: z.record(key, val).default({}),
  sources: z.record(key, z.string().max(300)).default({}),
  /** λ in W/(m·K) per material text, overriding the IFC or reference value */
  lambdas: z.record(z.string().max(200), z.object({ lambda: z.number().positive().max(500), source: z.string().max(300) })).default({}),
  assemblies: z.array(assemblySchema).max(30).default([]),
  materials: z.record(z.string().max(200), materialCircSchema).default({}),
  feedback: feedbackSchema.nullable().default(null),
  decisions: z.array(decisionSchema).max(100).default([]),
});
export type VariantInputs = z.infer<typeof variantInputsSchema>;

export const HAZARD_LEVELS = ['high', 'medium', 'low', 'none'] as const;
export type HazardLevel = (typeof HAZARD_LEVELS)[number];

export const pathwaySchema = z.object({
  name: z.string().min(1).max(120),
  source: z.string().min(1).max(300),
  /** kg CO₂e per m² and year (operational) */
  points: z.array(z.object({ year: z.number().int().min(2020).max(2060), value: z.number().min(0).max(1000) })).min(2).max(40),
});
export type Pathway = z.infer<typeof pathwaySchema>;

export const projectInputsSchema = z.object({
  values: z.record(key, val).default({}),
  sources: z.record(key, z.string().max(300)).default({}),
  hazards: z.record(key, z.enum(HAZARD_LEVELS).nullable()).default({}),
  pathway: pathwaySchema.nullable().default(null),
  /** Objectives the user cares most about (dashboard filter, never a weight in a score) */
  focus: z.array(key).max(20).default([]),
});
export type ProjectInputs = z.infer<typeof projectInputsSchema>;

export const emptyVariantInputs = (): VariantInputs => variantInputsSchema.parse({});
export const emptyProjectInputs = (): ProjectInputs => projectInputsSchema.parse({});

/** Stored JSON → inputs; anything unreadable falls back to empty (nothing entered). */
export function readVariantInputs(json: unknown): VariantInputs {
  const r = variantInputsSchema.safeParse(json ?? {});
  return r.success ? r.data : emptyVariantInputs();
}
export function readProjectInputs(json: unknown): ProjectInputs {
  const r = projectInputsSchema.safeParse(json ?? {});
  return r.success ? r.data : emptyProjectInputs();
}

/** A positive or zero finite number, else null (entered text or nothing). */
export function num(values: Record<string, Val>, k: string): number | null {
  const v = values[k];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
/** true / false when answered, null when not. */
export function yes(values: Record<string, Val>, k: string): boolean | null {
  const v = values[k];
  return typeof v === 'boolean' ? v : null;
}
export function str(values: Record<string, Val>, k: string): string | null {
  const v = values[k];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}
