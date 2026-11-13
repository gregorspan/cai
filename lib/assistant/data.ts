import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { lineItems, modelVersions, projects, results, variants } from '@/lib/db/schema';
import { loadEpds } from '@/lib/epd/store';
import { optimizeVariant } from '@/lib/optimize/optimizer';
import { computeForVariant, resolveVersionId } from '@/lib/variants/calc';
import type { AssistantData } from './tools';

/** Database-backed reads for the assistant tools. Read-only: nothing here inserts or updates. */
export const dbAssistantData: AssistantData = {
  async variant(variantId) {
    const [row] = await db
      .select({ id: variants.id, name: variants.name, status: variants.status, projectId: projects.id, projectName: projects.name, teamId: projects.teamId, gfaM2: projects.gfaM2 })
      .from(variants)
      .innerJoin(projects, eq(projects.id, variants.projectId))
      .where(eq(variants.id, variantId));
    return row ?? null;
  },
  async compute(variantId, allStages) {
    const versionId = await resolveVersionId(variantId);
    const { result } = await computeForVariant(variantId, { allStages, versionId });
    const [ver] = await db.select({ n: modelVersions.versionNumber }).from(modelVersions).where(eq(modelVersions.id, versionId));
    return { result, versionId, versionNumber: ver?.n ?? null };
  },
  async lineItem(lineItemId) {
    const [row] = await db
      .select({ id: lineItems.id, variantId: lineItems.variantId, modelVersionId: lineItems.modelVersionId })
      .from(lineItems)
      .where(eq(lineItems.id, lineItemId));
    return row ?? null;
  },
  async ledger(variantId, modelVersionId, lineItemId) {
    return db
      .select({
        id: results.id,
        stage: results.stage,
        kgCo2e: results.kgCo2e,
        calcVersion: results.calcVersion,
        methodVersion: results.methodVersion,
        epdId: results.epdId,
        epdVersion: results.epdVersion,
        isCurrent: results.isCurrent,
        createdAt: results.createdAt,
        supersededAt: results.supersededAt,
      })
      .from(results)
      .where(and(eq(results.variantId, variantId), eq(results.modelVersionId, modelVersionId), eq(results.lineItemId, lineItemId)))
      .orderBy(desc(results.createdAt), desc(results.id));
  },
  async epd(epdId) {
    return (await loadEpds([epdId])).get(epdId) ?? null;
  },
  optimize: (variantId, teamId, targetPct) => optimizeVariant(variantId, teamId, targetPct),
};
