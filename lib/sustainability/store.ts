import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects, variants } from '@/lib/db/schema';
import { HttpError } from '@/lib/auth/team';
import { projectInputsSchema, variantInputsSchema, type ProjectInputs, type VariantInputs } from './inputs';

function parse<T>(schema: { safeParse: (x: unknown) => { success: true; data: T } | { success: false; error: { issues: { path: (string | number)[]; message: string }[] } } }, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new HttpError(400, `Invalid input: ${r.error.issues.slice(0, 3).map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  return r.data;
}

/** Drops empty values so "not entered" is stored as absent, never as an empty string or zero. */
function compact<T extends { values: Record<string, unknown>; sources: Record<string, string> }>(x: T): T {
  const values = Object.fromEntries(Object.entries(x.values).filter(([, v]) => v !== null && v !== '' && v !== undefined));
  const sources = Object.fromEntries(Object.entries(x.sources).filter(([, v]) => v.trim() !== ''));
  return { ...x, values, sources };
}

export async function saveVariantInputs(variantId: number, body: unknown): Promise<VariantInputs> {
  const inputs = compact(parse<VariantInputs>(variantInputsSchema, body));
  await db.update(variants).set({ sustainability: inputs }).where(eq(variants.id, variantId));
  return inputs;
}

export async function saveProjectInputs(projectId: number, body: unknown): Promise<ProjectInputs> {
  const inputs = compact(parse<ProjectInputs>(projectInputsSchema, body));
  await db.update(projects).set({ sustainability: inputs }).where(eq(projects.id, projectId));
  return inputs;
}
