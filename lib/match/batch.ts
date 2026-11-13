import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { variants } from '@/lib/db/schema';
import { quarryStatus } from '@/lib/quarry/client';
import { recalculateVariant } from '@/lib/variants/calc';
import { contextFor, contextForLayer, groupUnmatched, matchMaterial, saveLayerMatch, saveMatch } from './matchLineItem';

export const BATCH_SIZE = 5;

export type BatchProgress = {
  variantId: number;
  status: 'matching' | 'ready' | 'error';
  totalLines: number;
  matchedLines: number;
  remainingMaterials: number;
  processed: { material: string; status: string; confidence: number; fromCache: boolean }[];
  errors: { material: string; error: string }[];
  quarryOffline: boolean;
  /** At least one material in this batch was matched against soda4LCA. */
  usedSoda4lca: boolean;
  done: boolean;
};

/** Matches the next BATCH_SIZE distinct materials of a variant, line items and layers (identical texts are matched once). */
export async function runMatchBatch(variantId: number, variantName: string, teamId: number): Promise<BatchProgress> {
  await db.update(variants).set({ status: 'matching', statusMessage: null }).where(eq(variants.id, variantId));
  const { groups } = await groupUnmatched(variantId);
  const batch = groups.slice(0, BATCH_SIZE);

  const processed: BatchProgress['processed'] = [];
  const errors: BatchProgress['errors'] = [];
  let quarryOffline = false;
  let usedSoda4lca = false;
  await Promise.all(
    batch.map(async (g) => {
      try {
        const ctx = g.items.length ? contextFor(g.items[0], variantName, teamId) : contextForLayer(g.layers[0].layer, g.layers[0].line, variantName, teamId);
        const m = await matchMaterial(ctx);
        quarryOffline ||= m.offline;
        usedSoda4lca ||= m.epdSource === 'soda4lca';
        await saveMatch(g.items.map((i) => i.id), m);
        await saveLayerMatch(g.layers.map((l) => l.layer.id), m);
        processed.push({ material: ctx.materialText, status: m.status, confidence: m.confidence, fromCache: m.fromCache });
      } catch (e) {
        errors.push({ material: g.items[0]?.materialText ?? g.layers[0]?.layer.materialText ?? g.key, error: (e as Error).message });
      }
    })
  );

  const after = await groupUnmatched(variantId);
  const done = after.groups.length === 0;
  let status: BatchProgress['status'] = 'matching';
  if (done) {
    await recalculateVariant(variantId);
    status = 'ready';
    await db.update(variants).set({ status: 'ready', statusMessage: null }).where(eq(variants.id, variantId));
  } else if (errors.length && processed.length === 0) {
    status = 'error';
    await db
      .update(variants)
      .set({ status: 'error', statusMessage: errors.map((e) => `${e.material}: ${e.error}`).join('\n').slice(0, 2000) })
      .where(eq(variants.id, variantId));
  }
  return {
    variantId,
    status,
    totalLines: after.total,
    matchedLines: after.matched,
    remainingMaterials: after.groups.length,
    processed,
    errors,
    quarryOffline: quarryOffline || quarryStatus().online === false,
    usedSoda4lca,
    done,
  };
}
