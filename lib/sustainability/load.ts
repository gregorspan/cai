import { and, asc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { ifcElements, projects, variants } from '@/lib/db/schema';
import { computeForVariant, resolveVersionId } from '@/lib/variants/calc';
import { energyForVariants } from '@/lib/wholelife/store';
import { readProjectInputs, readVariantInputs } from './inputs';
import { buildScenario } from './scenario';
import type { ProjectContext, Scenario } from './types';

/**
 * Project context and one Scenario per ready variant (latest version, stages limited by plan).
 * Caller must have checked that the project belongs to the user's team.
 */
export async function loadSustainability(projectId: number, allStages: boolean): Promise<{ project: ProjectContext; scenarios: Scenario[] }> {
  const [p] = await db.select().from(projects).where(eq(projects.id, projectId));
  const project: ProjectContext = { id: p.id, name: p.name, gfaM2: p.gfaM2, buildingType: p.buildingType, inputs: readProjectInputs(p.sustainability) };
  const vs = (await db.select().from(variants).where(eq(variants.projectId, projectId)).orderBy(asc(variants.id))).filter((v) => v.status === 'ready');
  const energy = await energyForVariants(vs.map((v) => v.id));
  const scenarios: Scenario[] = [];
  for (const v of vs) {
    const versionId = await resolveVersionId(v.id);
    const { data, result } = await computeForVariant(v.id, { allStages, versionId });
    const elements = await db
      .select({
        globalId: ifcElements.globalId,
        ifcType: ifcElements.ifcType,
        name: ifcElements.name,
        areaM2: ifcElements.areaM2,
        thermalTransmittance: ifcElements.thermalTransmittance,
        materialLayers: ifcElements.materialLayers,
      })
      .from(ifcElements)
      .where(and(eq(ifcElements.variantId, v.id), eq(ifcElements.modelVersionId, versionId)));
    scenarios.push(
      buildScenario({
        id: v.id,
        name: v.name,
        result,
        lines: data.lineRows.map((l) => ({
          materialText: l.materialText,
          description: l.description,
          elementType: l.elementType,
          ifcGlobalId: l.ifcGlobalId,
          thicknessM: l.thicknessM,
          densityKgM3: l.densityKgM3,
          quantity: l.quantity,
          unit: l.unit,
          rowIndex: l.rowIndex,
        })),
        elements,
        energy: energy.get(v.id) ?? [],
        inputs: readVariantInputs(v.sustainability),
      }),
    );
  }
  return { project, scenarios };
}
