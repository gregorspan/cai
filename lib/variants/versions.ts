/**
 * Model versions (issue #17): pure, DB-free logic. Every import of a variant's source files
 * creates a new `model_versions` row; line items, IFC elements and stored results point at the
 * version they came from, so older versions and their results stay intact. Elements keep their
 * IFC GlobalId across versions, so a later diff (#13) can join on it.
 */
import { createHash } from 'node:crypto';
import type { LineResult } from '@/lib/calc/engine';
import type { ParsedBoq } from '@/lib/import/boq';
import type { ParsedIfcElement } from '@/lib/import/ifc';
import type { QuantitySource } from '@/lib/import/quantity-source';
import type { LineItem, ModelVersion, Stage } from '@/lib/db/schema';
import { LINK_THRESHOLD, tokenOverlap } from '@/lib/text/similarity';

export type UploadedFile = { name: string; data: Uint8Array };

type VersionRef = Pick<ModelVersion, 'id' | 'versionNumber'>;

export function sha256Hex(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

/**
 * Name and hash that identify the uploaded source of a version. BOQ only: sha256 of the BOQ
 * bytes. BOQ + IFC: sha256 of "<boq sha256>:<ifc sha256>", so a changed model also changes it.
 */
export function sourceFingerprint(boq: UploadedFile, ifc?: UploadedFile | null): { sourceFileName: string; sourceFileHash: string } {
  const boqHash = sha256Hex(boq.data);
  if (!ifc) return { sourceFileName: boq.name, sourceFileHash: boqHash };
  return { sourceFileName: `${boq.name} + ${ifc.name}`, sourceFileHash: sha256Hex(`${boqHash}:${sha256Hex(ifc.data)}`) };
}

/** 1 for the first import, otherwise one above the highest existing number (gaps are kept). */
export function nextVersionNumber(versions: Pick<ModelVersion, 'versionNumber'>[]): number {
  return versions.reduce((max, v) => Math.max(max, v.versionNumber), 0) + 1;
}

/** The current version: the one with the highest version number. */
export function latestVersion<T extends Pick<ModelVersion, 'versionNumber'>>(versions: T[]): T | null {
  return versions.reduce<T | null>((best, v) => (!best || v.versionNumber > best.versionNumber ? v : best), null);
}

/**
 * Version to show: the requested version number if it exists, otherwise the latest.
 * `isLatest` tells the UI whether the view is editable (older versions are read-only).
 */
export function pickVersion<T extends Pick<ModelVersion, 'versionNumber'>>(
  versions: T[],
  requested?: number | null
): { version: T | null; isLatest: boolean } {
  const latest = latestVersion(versions);
  const asked = requested == null ? undefined : versions.find((v) => v.versionNumber === requested);
  const version = asked ?? latest;
  return { version, isLatest: !!version && version === latest };
}

/** Picks the line item an IFC element links to. Exact GlobalId first, then material-name overlap. */
export function linkElement(
  el: ParsedIfcElement,
  items: Pick<LineItem, 'id' | 'rowIndex' | 'ifcGlobalId' | 'materialText' | 'description'>[]
): { lineItemId: number; method: 'global_id' | 'material' } | null {
  const byGuid = items.filter((i) => i.ifcGlobalId === el.globalId).sort((a, b) => a.rowIndex - b.rowIndex);
  if (byGuid.length) {
    // Prefer the layer whose material is the element's first material (structural layer order).
    const primary = byGuid.find((i) => el.materialNames.includes(i.materialText)) ?? byGuid[0];
    return { lineItemId: primary.id, method: 'global_id' };
  }
  let best: { id: number; score: number; row: number } | null = null;
  for (const i of items) {
    if (i.ifcGlobalId) continue; // rows that name another element are not candidates
    const score = Math.max(0, ...el.materialNames.map((m) => tokenOverlap(m, i.materialText)));
    if (score >= LINK_THRESHOLD && (!best || score > best.score || (score === best.score && i.rowIndex < best.row))) {
      best = { id: i.id, score, row: i.rowIndex };
    }
  }
  return best ? { lineItemId: best.id, method: 'material' } : null;
}

type Scope = { variantId: number; modelVersionId: number };

/** Line item rows for one version of a parsed BOQ. */
export function lineItemRows(
  boq: Pick<ParsedBoq, 'items' | 'sheetName' | 'mappingSource'>,
  scope: Scope,
  source: QuantitySource
) {
  return boq.items.map((it) => ({
    variantId: scope.variantId,
    modelVersionId: scope.modelVersionId,
    rowIndex: it.rowIndex,
    code: it.code,
    description: it.description,
    materialText: it.materialText,
    quantity: it.quantity,
    unit: it.unit,
    rawUnit: it.rawUnit,
    thicknessM: it.thicknessM,
    densityKgM3: it.densityKgM3,
    ifcGlobalId: it.ifcGlobalId,
    elementType: it.elementType,
    source,
    rawJson: { sheet: boq.sheetName, mapping: boq.mappingSource, row: it.raw },
  }));
}

/** IFC element rows for one version, linked to that version's (already inserted) line items only. */
export function ifcElementRows(
  parsed: ParsedIfcElement[],
  items: Pick<LineItem, 'id' | 'rowIndex' | 'ifcGlobalId' | 'materialText' | 'description'>[],
  scope: Scope
) {
  return parsed.map((el) => {
    const link = linkElement(el, items);
    return {
      variantId: scope.variantId,
      modelVersionId: scope.modelVersionId,
      globalId: el.globalId,
      ifcType: el.ifcType,
      name: el.name,
      tag: el.tag,
      materialNames: el.materialNames,
      volumeM3: el.volumeM3,
      areaM2: el.areaM2,
      storeyName: el.storeyName,
      storeyElevation: el.storeyElevation,
      lineItemId: link?.lineItemId ?? null,
      linkMethod: link?.method ?? null,
    };
  });
}

export type ResultRow = Scope & { lineItemId: number; stage: Stage; kgCo2e: number; calcVersion: string };

/** Rows stored in `results` for a computed version (included lines only, one row per stage). */
export function resultRows(lines: Pick<LineResult, 'lineItemId' | 'included' | 'stages'>[], scope: Scope, calcVersion: string): ResultRow[] {
  return lines
    .filter((l) => l.included)
    .flatMap((l) => l.stages.map((s) => ({ ...scope, lineItemId: l.lineItemId, stage: s.stage, kgCo2e: s.kgCo2e, calcVersion })));
}

/**
 * Recalculating a version replaces only that version's stored results; other versions keep theirs.
 * Same rule as the `DELETE … WHERE model_version_id = ?` in `recalculateVariant`.
 */
export function replaceVersionResults<T extends { modelVersionId: number | null }>(stored: T[], modelVersionId: number, fresh: T[]): T[] {
  return [...stored.filter((r) => r.modelVersionId !== modelVersionId), ...fresh];
}

/**
 * Where an element (by IFC GlobalId) appears across a variant's versions, oldest first.
 * Versions without the element are omitted. Basis for a later per-revision diff (#13).
 */
export function elementAcrossVersions<E extends { globalId: string; modelVersionId: number | null }>(
  elements: E[],
  versions: VersionRef[],
  globalId: string
): { versionNumber: number; modelVersionId: number; element: E }[] {
  const byId = new Map(versions.map((v) => [v.id, v.versionNumber]));
  return elements
    .filter((e) => e.globalId === globalId && e.modelVersionId !== null && byId.has(e.modelVersionId))
    .map((e) => ({ versionNumber: byId.get(e.modelVersionId!)!, modelVersionId: e.modelVersionId!, element: e }))
    .sort((a, b) => a.versionNumber - b.versionNumber);
}
