import { and, asc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { ifcElements, modelVersions } from '@/lib/db/schema';
import { aggregateByStorey, elementsByLine } from '@/lib/calc/storeys';
import { runMonteCarlo } from '@/lib/calc/montecarlo';
import type { UncertaintySettings } from '@/lib/calc/uncertainty';
import { EntitlementError, type Entitlements } from '@/lib/entitlements';
import { computeForVariant, resolveVersionId } from '@/lib/variants/calc';
import { currentReceipt } from '@/lib/receipt/service';
import { buildReport, type ReportEpdDetails, type ReportModel } from './model';

/** Plan gate for the report export (Studio only). */
export function assertReportExport(ent: Pick<Entitlements, 'reportExport'>) {
  if (!ent.reportExport) throw new EntitlementError('The EPBD-style report export (PDF and XLSX) is part of the Studio plan');
}

/**
 * Loads everything the report needs for the latest version of a variant and builds the model.
 * The caller has checked the team owns the variant and the plan allows the export. Always all
 * stages and GWP-total (the signed values), whatever the page's biogenic toggle shows.
 */
export async function loadReportModel(opts: {
  teamId: number;
  variantId: number;
  project: { name: string; buildingType: string | null; gfaM2: number | null };
  variant: { name: string; boqFilename: string | null; ifcFilename: string | null };
  uncertainty: UncertaintySettings;
  now?: Date;
}): Promise<ReportModel> {
  const versionId = await resolveVersionId(opts.variantId);
  const { data, result, lines } = await computeForVariant(opts.variantId, { allStages: true, versionId });
  const [version] = await db.select({ n: modelVersions.versionNumber }).from(modelVersions).where(eq(modelVersions.id, versionId));
  const els = await db
    .select()
    .from(ifcElements)
    .where(and(eq(ifcElements.variantId, opts.variantId), eq(ifcElements.modelVersionId, versionId)))
    .orderBy(asc(ifcElements.ifcType), asc(ifcElements.tag));
  const storeys = els.length ? aggregateByStorey(result.lines, elementsByLine(data.lineRows, els), result.byStageGroup) : null;

  const mc = runMonteCarlo(
    [{
      key: String(opts.variantId),
      lines,
      quantitySources: {
        lines: Object.fromEntries(data.lineRows.map((l) => [l.id, l.source])),
        layers: Object.fromEntries(data.layerRows.map((l) => [l.id, l.source])),
      },
    }],
    { settings: opts.uncertainty }
  );

  const { receipt } = await currentReceipt(opts.variantId, opts.teamId);
  const epdDetails: Record<number, ReportEpdDetails> = {};
  for (const [id, e] of data.epds) epdDetails[id] = { scheme: e.scheme, standard: e.standard, publicationDate: e.publicationDate };

  return buildReport({
    generatedAt: (opts.now ?? new Date()).toISOString(),
    project: opts.project,
    variant: { ...opts.variant, modelVersion: version?.n ?? null },
    result,
    epdDetails,
    storeys,
    uncertainty: { runs: mc.runs, seed: mc.seed, settings: mc.settings, result: mc.variants[0] },
    receipt: {
      id: receipt.id,
      sha256: receipt.sha256,
      signed: !!receipt.hmac,
      generatedAt: String((receipt.payload as { generated_at?: unknown }).generated_at ?? receipt.createdAt.toISOString()),
    },
  });
}
