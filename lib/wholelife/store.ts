import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { variantEnergy } from '@/lib/db/schema';
import type { EnergyInput } from '@/lib/calc/wholelife';
import { END_USES, ENERGY_CARRIER_KEYS, type EndUse, type EnergyCarrier } from '@/lib/calc/wholelife-config';

export const energyInputSchema = z.object({
  end_use: z.enum(END_USES),
  carrier: z.enum(ENERGY_CARRIER_KEYS),
  kwh_per_year: z.number().finite().min(0).max(1e9),
  factor_kg_per_kwh: z.number().finite().min(0).max(10).nullable().optional(),
});
export const energyPutSchema = z.object({ rows: z.array(energyInputSchema).max(50) });
type EnergyRowBody = z.infer<typeof energyInputSchema>;

const toInput = (r: typeof variantEnergy.$inferSelect): EnergyInput => ({
  endUse: r.endUse as EndUse,
  carrier: r.carrier as EnergyCarrier,
  kwhPerYear: r.kwhPerYear,
  factorKgPerKwh: r.factorKgPerKwh,
});

/** Energy rows per variant id (variants without rows are absent: "not entered", not zero). */
export async function energyForVariants(variantIds: number[]): Promise<Map<number, EnergyInput[]>> {
  const out = new Map<number, EnergyInput[]>();
  if (!variantIds.length) return out;
  const rows = await db.select().from(variantEnergy).where(inArray(variantEnergy.variantId, variantIds)).orderBy(variantEnergy.id);
  for (const r of rows) out.set(r.variantId, [...(out.get(r.variantId) ?? []), toInput(r)]);
  return out;
}

/** Replaces all energy rows of a variant. Rows with the same end use and carrier are added up. */
export async function saveEnergy(variantId: number, rows: EnergyRowBody[]): Promise<EnergyInput[]> {
  const merged = new Map<string, EnergyRowBody>();
  for (const r of rows) {
    const k = `${r.end_use}|${r.carrier}`;
    const cur = merged.get(k);
    merged.set(k, cur ? { ...cur, kwh_per_year: cur.kwh_per_year + r.kwh_per_year, factor_kg_per_kwh: r.factor_kg_per_kwh ?? cur.factor_kg_per_kwh } : r);
  }
  return db.transaction(async (tx) => {
    await tx.delete(variantEnergy).where(eq(variantEnergy.variantId, variantId));
    if (!merged.size) return [];
    const ins = await tx
      .insert(variantEnergy)
      .values([...merged.values()].map((r) => ({ variantId, endUse: r.end_use, carrier: r.carrier, kwhPerYear: r.kwh_per_year, factorKgPerKwh: r.factor_kg_per_kwh ?? null })))
      .returning();
    return ins.map(toInput);
  });
}
