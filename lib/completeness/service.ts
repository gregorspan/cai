import { computeForVariant, resolveVersionId } from '@/lib/variants/calc';
import { assessVariant, elementsOfVersion, siblingTotals } from './load';

/** Assessment of a variant's latest version, for API routes (#23). */
export async function assessLatest(variant: { id: number; projectId: number }, allStages: boolean) {
  const versionId = await resolveVersionId(variant.id);
  const { data, result } = await computeForVariant(variant.id, { allStages, versionId });
  return assessVariant({
    data,
    result,
    elements: await elementsOfVersion(variant.id, versionId),
    allStages,
    siblingTotalsKg: await siblingTotals(variant.projectId, variant.id),
  });
}
