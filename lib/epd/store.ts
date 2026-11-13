import { and, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { epdStageValues, epds, type Epd, type EpdSource } from '@/lib/db/schema';
import type { EngineEpd, Stage } from '@/lib/calc/engine';
import type { NormalizedEpd } from '@/lib/quarry/normalize';
import { tokens } from '@/lib/text/similarity';

export type EpdWithStages = Epd & { stages: Partial<Record<Stage, number>>; stagePages: Partial<Record<Stage, number | null>> };

export async function upsertEpd(
  epd: Omit<NormalizedEpd['epd'], 'source' | 'pdfPage'> & { source: EpdSource; pdfPage: number | null; teamId?: number | null; confirmed?: boolean },
  stages: Partial<Record<Stage, number>>,
  stagePages: Partial<Record<Stage, number | null>> = {}
): Promise<number> {
  return db.transaction(async (tx) => {
    const values = {
      source: epd.source,
      externalId: epd.externalId,
      productName: epd.productName,
      manufacturer: epd.manufacturer,
      manufacturerCountry: epd.manufacturerCountry,
      category: epd.category,
      declaredUnit: epd.declaredUnit,
      declaredUnitAmount: epd.declaredUnitAmount,
      densityKgM3: epd.densityKgM3,
      validUntil: epd.validUntil,
      sourceUrl: epd.sourceUrl,
      pdfPage: epd.pdfPage,
      documentCode: epd.documentCode,
      qualityFlags: epd.qualityFlags,
      teamId: epd.teamId ?? null,
      confirmed: epd.confirmed ?? true,
      rawJson: epd.rawJson as object,
      fetchedAt: new Date(),
    };
    const [row] = await tx
      .insert(epds)
      .values(values)
      .onConflictDoUpdate({ target: [epds.source, epds.externalId], set: values })
      .returning({ id: epds.id });
    await tx.delete(epdStageValues).where(eq(epdStageValues.epdId, row.id));
    const stageRows = Object.entries(stages).map(([stage, gwp]) => ({
      epdId: row.id,
      stage: stage as Stage,
      gwpTotal: gwp!,
      pdfPage: stagePages[stage as Stage] ?? null,
    }));
    if (stageRows.length) await tx.insert(epdStageValues).values(stageRows);
    return row.id;
  });
}

export async function loadEpds(ids: number[]): Promise<Map<number, EpdWithStages>> {
  const out = new Map<number, EpdWithStages>();
  if (!ids.length) return out;
  const rows = await db.select().from(epds).where(inArray(epds.id, ids));
  const sv = await db.select().from(epdStageValues).where(inArray(epdStageValues.epdId, ids));
  for (const r of rows) out.set(r.id, { ...r, stages: {}, stagePages: {} });
  for (const s of sv) {
    const e = out.get(s.epdId);
    if (!e) continue;
    e.stages[s.stage] = s.gwpTotal;
    e.stagePages[s.stage] = s.pdfPage;
  }
  return out;
}

export async function findEpd(source: string, externalId: string): Promise<EpdWithStages | null> {
  const [row] = await db
    .select({ id: epds.id })
    .from(epds)
    .where(and(eq(epds.source, source as EpdSource), eq(epds.externalId, externalId)));
  if (!row) return null;
  return (await loadEpds([row.id])).get(row.id) ?? null;
}

export function toEngineEpd(e: EpdWithStages): EngineEpd {
  return {
    id: e.id,
    source: e.source,
    externalId: e.externalId,
    productName: e.productName,
    manufacturer: e.manufacturer,
    manufacturerCountry: e.manufacturerCountry,
    documentCode: e.documentCode,
    declaredUnit: e.declaredUnit,
    declaredUnitAmount: e.declaredUnitAmount,
    densityKgM3: e.densityKgM3,
    validUntil: e.validUntil,
    sourceUrl: e.sourceUrl,
    pdfPage: e.pdfPage,
    stages: e.stages,
    qualityFlags: e.qualityFlags,
  };
}

/** Last fallback: search EPDs already in the DB (shared Quarry/soda4LCA data + this team's PDFs). */
export async function searchCachedEpds(text: string, teamId: number | null, limit = 15): Promise<EpdWithStages[]> {
  const toks = tokens(text).filter((t) => t.length > 2).slice(0, 6);
  if (!toks.length) return [];
  const visible = teamId
    ? or(sql`${epds.teamId} is null`, eq(epds.teamId, teamId))
    : sql`${epds.teamId} is null`;
  const rows = await db
    .select({ id: epds.id })
    .from(epds)
    .where(
      and(
        visible,
        eq(epds.confirmed, true),
        or(...toks.flatMap((t) => [ilike(epds.productName, `%${t}%`), ilike(epds.category, `%${t}%`)]))
      )
    )
    .limit(limit);
  const map = await loadEpds(rows.map((r) => r.id));
  return [...map.values()];
}

export function cacheCandidateSummary(e: EpdWithStages) {
  return {
    id: `cache:${e.id}`,
    epd_source: e.source,
    name: e.productName,
    manufacturer: e.manufacturer,
    country: e.manufacturerCountry,
    category: e.category,
    declared_unit: `${e.declaredUnitAmount} ${e.declaredUnit}`,
    density_kg_m3: e.densityKgM3,
    stages: Object.keys(e.stages),
    a1a3_gwp: e.stages['A1-A3'] ?? null,
    valid_until: e.validUntil,
    quality_flags: e.qualityFlags,
  };
}
