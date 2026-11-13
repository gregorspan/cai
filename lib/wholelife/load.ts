import { asc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { variants } from '@/lib/db/schema';
import { trimResult, type EnergyInput, type WlResult } from '@/lib/calc/wholelife';
import { computeForVariant } from '@/lib/variants/calc';
import { energyForVariants } from './store';

export type WholeLifeVariantData = { id: number; name: string; result: WlResult; energy: EnergyInput[] };

/**
 * Ready variants of a project with their existing embodied-carbon result (latest version, stages
 * limited by plan) and their entered energy rows. Caller must have checked the project's team.
 */
export async function loadWholeLifeVariants(projectId: number, allStages: boolean): Promise<WholeLifeVariantData[]> {
  const vs = await db.select().from(variants).where(eq(variants.projectId, projectId)).orderBy(asc(variants.id));
  const ready = vs.filter((v) => v.status === 'ready');
  const energy = await energyForVariants(ready.map((v) => v.id));
  const out: WholeLifeVariantData[] = [];
  for (const v of ready) {
    const { result } = await computeForVariant(v.id, { allStages });
    out.push({ id: v.id, name: v.name, result: trimResult(result), energy: energy.get(v.id) ?? [] });
  }
  return out;
}
