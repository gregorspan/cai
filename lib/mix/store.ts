/**
 * Database side of the per-element material choice (see ./element.ts).
 *
 * Imported variants are never changed: the first change creates "<name> – custom" (a copy of the
 * latest version), and every later change adds a new version to that custom variant. Versions are
 * snapshots, so the history of changes stays visible and older results are kept (append-only).
 */
import { and, asc, eq, inArray, like } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { epds, ifcElements, layers, lineItems, matches, modelVersions, results, variantModels, variants, type LineItem } from '@/lib/db/schema';
import { HttpError } from '@/lib/auth/team';
import { getProduct } from '@/lib/quarry/client';
import { normalizeQuarryProduct } from '@/lib/quarry/normalize';
import { upsertNormalizedEpd } from '@/lib/epd/store';
import { fetchSoda4lcaEpd, parseSoda4lcaExternalId, Soda4lcaUnavailableError } from '@/lib/epd/soda4lca';
import { listVersions, recalculateVariant, resolveVersionId } from '@/lib/variants/calc';
import { nextVersionNumber } from '@/lib/variants/versions';
import { changeNote, CUSTOM_NOTE_PREFIX, customName, isCustomMixNote, linesOfElement, linesWithTag, planBuildUp, type ElementChange, type EpdChoice } from './element';

export type OptionLine = { lineItemId: number; code: string | null; material: string; quantity: number; unit: string; epd: string | null; status: string | null; a1a3: number | null };
export type BuildUpOption = { variantId: number; name: string; lines: OptionLine[]; a1a3: number | null; counted: number };
export type ElementOptions = { tag: string | null; label: string; current: OptionLine[]; currentA1a3: number | null; alternatives: BuildUpOption[]; isCustom: boolean };

/** Whether the variant was created by this feature (its first version carries the custom note). */
export async function isCustomVariant(variantId: number): Promise<boolean> {
  const vs = await listVersions(variantId);
  return isCustomMixNote(vs[vs.length - 1]?.note);
}

async function elementOf(variantId: number, versionId: number, globalId: string) {
  const [el] = await db
    .select()
    .from(ifcElements)
    .where(and(eq(ifcElements.variantId, variantId), eq(ifcElements.modelVersionId, versionId), eq(ifcElements.globalId, globalId)));
  if (!el) throw new HttpError(404, 'Element not found in the latest version of this variant');
  return el;
}

async function linesOfVersion(variantId: number, versionId: number) {
  return db.select().from(lineItems).where(and(eq(lineItems.variantId, variantId), eq(lineItems.modelVersionId, versionId))).orderBy(asc(lineItems.rowIndex));
}

/** Line summaries with EPD name, match status and current A1–A3 result. */
async function describe(lines: LineItem[]): Promise<{ rows: OptionLine[]; a1a3: number | null; counted: number }> {
  if (!lines.length) return { rows: [], a1a3: null, counted: 0 };
  const ids = lines.map((l) => l.id);
  const ms = await db.select({ lineItemId: matches.lineItemId, status: matches.status, epd: epds.productName }).from(matches).leftJoin(epds, eq(epds.id, matches.epdId)).where(inArray(matches.lineItemId, ids));
  const rs = await db
    .select({ lineItemId: results.lineItemId, kg: results.kgCo2e })
    .from(results)
    .where(and(inArray(results.lineItemId, ids), eq(results.stage, 'A1-A3'), eq(results.isCurrent, true)));
  const m = new Map(ms.map((x) => [x.lineItemId, x]));
  const kg = new Map<number, number>();
  for (const r of rs) kg.set(r.lineItemId, (kg.get(r.lineItemId) ?? 0) + r.kg);
  const rows = lines.map((l) => ({
    lineItemId: l.id,
    code: l.code,
    material: l.materialText,
    quantity: l.quantity,
    unit: l.unit,
    epd: m.get(l.id)?.epd ?? null,
    status: m.get(l.id)?.status ?? null,
    a1a3: kg.get(l.id) ?? null,
  }));
  const counted = rows.filter((r) => r.a1a3 !== null);
  return { rows, a1a3: counted.length ? counted.reduce((a, r) => a + r.a1a3!, 0) : null, counted: counted.length };
}

/** What the picker shows for one element: its current lines and the same element in the other variants. */
export async function elementOptions(variantId: number, projectId: number, globalId: string): Promise<ElementOptions> {
  const versionId = await resolveVersionId(variantId);
  const el = await elementOf(variantId, versionId, globalId);
  const own = linesOfElement(await linesOfVersion(variantId, versionId), el);
  const current = await describe(own);
  const alternatives: BuildUpOption[] = [];
  if (el.tag) {
    const siblings = await db.select().from(variants).where(and(eq(variants.projectId, projectId), eq(variants.status, 'ready'))).orderBy(asc(variants.id));
    for (const s of siblings) {
      if (s.id === variantId) continue;
      const lines = linesWithTag(await linesOfVersion(s.id, await resolveVersionId(s.id)), el.tag);
      if (!lines.length) continue;
      const d = await describe(lines);
      alternatives.push({ variantId: s.id, name: s.name, lines: d.rows, a1a3: d.a1a3, counted: d.counted });
    }
  }
  return { tag: el.tag, label: [el.tag, el.name].filter(Boolean).join(' · ') || el.globalId, current: current.rows, currentA1a3: current.a1a3, alternatives, isCustom: await isCustomVariant(variantId) };
}

async function resolveEpd(teamId: number, choice: EpdChoice): Promise<{ id: number; name: string }> {
  if (choice.source === 'quarry') {
    const n = normalizeQuarryProduct(await getProduct(choice.quarryProductId));
    if (!n) throw new HttpError(422, 'This Quarry product has no GWP data');
    return { id: await upsertNormalizedEpd(n), name: n.epd.productName };
  }
  if (choice.source === 'soda4lca') {
    const { uuid, version } = parseSoda4lcaExternalId(choice.externalId);
    const n = await fetchSoda4lcaEpd(uuid, version).catch((e) => {
      throw e instanceof Soda4lcaUnavailableError ? new HttpError(503, e.message) : e;
    });
    if (!n) throw new HttpError(422, 'This soda4LCA dataset has no GWP data');
    return { id: await upsertNormalizedEpd(n), name: n.epd.productName };
  }
  const [e] = await db.select().from(epds).where(eq(epds.id, choice.epdId));
  if (!e || (e.teamId !== null && e.teamId !== teamId)) throw new HttpError(404, 'EPD not found');
  if (!e.confirmed) await db.update(epds).set({ confirmed: true }).where(eq(epds.id, e.id));
  return { id: e.id, name: e.productName };
}

/**
 * Applies one element change and returns where it was saved: a new custom variant (when changing
 * an imported variant) or a new version of the custom variant.
 */
export async function applyElementChange(teamId: number, variantId: number, change: ElementChange) {
  const [src] = await db.select().from(variants).where(eq(variants.id, variantId));
  const versions = await listVersions(variantId);
  const srcVersion = versions[0];
  if (!srcVersion) throw new HttpError(409, 'This variant has no imported version');
  const custom = isCustomMixNote(versions[versions.length - 1]?.note);

  const srcLines = await linesOfVersion(variantId, srcVersion.id);
  const el = await elementOf(variantId, srcVersion.id, change.globalId);
  const tag = el.tag ?? el.globalId;

  // Resolve what changes before writing anything (network calls stay outside the transaction).
  let lines: (LineItem & { fromDonor?: boolean })[] = srcLines;
  let donorLines: LineItem[] = [];
  let epdSwap: { lineItemId: number; epdId: number; name: string } | null = null;
  let detail: string;
  if (change.kind === 'buildup') {
    const [donor] = await db.select().from(variants).where(eq(variants.id, change.fromVariantId));
    if (!donor || donor.projectId !== src.projectId) throw new HttpError(400, 'The other variant must belong to the same project');
    if (!el.tag) throw new HttpError(400, 'This element has no tag, so it cannot be found in other variants');
    donorLines = linesWithTag(await linesOfVersion(donor.id, await resolveVersionId(donor.id)), el.tag);
    if (!donorLines.length) throw new HttpError(400, `${donor.name} has no lines for ${el.tag}`);
    const plan = planBuildUp(srcLines, donorLines, el);
    lines = [...plan.keep, ...plan.add.map((l) => ({ ...l, fromDonor: true }))];
    detail = donor.name;
  } else {
    if (!linesOfElement(srcLines, el).some((l) => l.id === change.lineItemId)) throw new HttpError(400, 'This line does not belong to the element');
    const epd = await resolveEpd(teamId, change.epd);
    epdSwap = { lineItemId: change.lineItemId, epdId: epd.id, name: epd.name };
    const before = srcLines.find((l) => l.id === change.lineItemId)!;
    detail = `${before.materialText} → ${epd.name}`;
  }
  const note = changeNote(tag, change, detail);

  const ids = lines.map((l) => l.id);
  const srcMatches = ids.length ? await db.select().from(matches).where(inArray(matches.lineItemId, ids)) : [];
  const srcLayers = ids.length ? await db.select().from(layers).where(inArray(layers.lineItemId, ids)) : [];
  const srcEls = await db.select().from(ifcElements).where(and(eq(ifcElements.variantId, variantId), eq(ifcElements.modelVersionId, srcVersion.id)));

  const target = await db.transaction(async (tx) => {
    let targetId = variantId;
    let versionNumber: number;
    if (custom) {
      versionNumber = nextVersionNumber(versions);
    } else {
      const base = customName(src.name);
      const taken = await tx.select({ name: variants.name }).from(variants).where(and(eq(variants.projectId, src.projectId), like(variants.name, `${base}%`)));
      const name = taken.length ? `${base} ${taken.length + 1}` : base;
      const [v] = await tx
        .insert(variants)
        .values({ projectId: src.projectId, name, boqFilename: src.boqFilename, ifcFilename: src.ifcFilename, ifcWarning: src.ifcWarning, sustainability: src.sustainability, status: 'matching' })
        .returning();
      targetId = v.id;
      versionNumber = 1;
      const [model] = await tx.select().from(variantModels).where(eq(variantModels.variantId, variantId));
      if (model) await tx.insert(variantModels).values({ variantId: v.id, filename: model.filename, data: model.data });
    }
    const [ver] = await tx
      .insert(modelVersions)
      .values({
        variantId: targetId,
        versionNumber,
        sourceFileName: srcVersion.sourceFileName,
        sourceFileHash: srcVersion.sourceFileHash,
        note: custom ? note : `${CUSTOM_NOTE_PREFIX} ${src.name} v${srcVersion.versionNumber}; ${note}`,
      })
      .returning();

    const idMap = new Map<number, number>();
    for (const l of lines) {
      const { id, variantId: _v, modelVersionId: _mv, fromDonor: _d, ...rest } = l;
      const swapped = epdSwap?.lineItemId === id;
      const [n] = await tx
        .insert(lineItems)
        .values({ ...rest, materialText: swapped ? epdSwap!.name : rest.materialText, variantId: targetId, modelVersionId: ver.id })
        .returning({ id: lineItems.id });
      idMap.set(id, n.id);
    }
    for (const m of srcMatches) {
      const { id: _id, lineItemId, updatedAt: _u, ...rest } = m;
      const swapped = epdSwap?.lineItemId === lineItemId;
      await tx.insert(matches).values({
        ...rest,
        lineItemId: idMap.get(lineItemId)!,
        ...(swapped ? { epdId: epdSwap!.epdId, confidence: 1, status: 'confirmed' as const, decidedStatus: 'confirmed' as const, conversionFactor: null, conversionNote: null, reasoning: `Changed by the user in 3D (was “${srcLines.find((x) => x.id === lineItemId)?.materialText}”).` } : {}),
      });
    }
    // A swapped line without a match of its own (e.g. never matched) gets one.
    if (epdSwap && !srcMatches.some((m) => m.lineItemId === epdSwap!.lineItemId)) {
      await tx.insert(matches).values({ lineItemId: idMap.get(epdSwap.lineItemId)!, epdId: epdSwap.epdId, confidence: 1, status: 'confirmed', decidedStatus: 'confirmed', reasoning: 'Chosen by the user in 3D.' });
    }
    const donorIds = new Set(donorLines.map((l) => l.id));
    for (const x of srcLayers) {
      const { id: _id, lineItemId, modelVersionId: _mv, createdAt: _c, ...rest } = x;
      await tx.insert(layers).values({ ...rest, lineItemId: idMap.get(lineItemId)!, modelVersionId: ver.id, ifcElementGlobalId: donorIds.has(lineItemId) ? el.globalId : rest.ifcElementGlobalId });
    }
    if (srcEls.length) {
      await tx.insert(ifcElements).values(
        srcEls.map(({ id: _id, variantId: _v, modelVersionId: _mv, lineItemId, ...rest }) => ({ ...rest, variantId: targetId, modelVersionId: ver.id, lineItemId: lineItemId ? (idMap.get(lineItemId) ?? null) : null })),
      );
    }
    return { variantId: targetId, versionNumber };
  });

  await recalculateVariant(target.variantId);
  if (!custom) await db.update(variants).set({ status: 'ready' }).where(eq(variants.id, target.variantId));
  return { ...target, projectId: src.projectId, created: !custom, note };
}
