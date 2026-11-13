import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { computeVariant, type EngineLine } from '@/lib/calc/engine';
import { applyLedger, currentResults, planLedger, resultsToStore, type StoredResult } from '@/lib/calc/ledger';
import { parseBoq } from '@/lib/import/boq';
import type { ParsedIfcElement } from '@/lib/import/ifc';
import {
  elementAcrossVersions,
  ifcElementRows,
  lineItemRows,
  nextVersionNumber,
  pickVersion,
  sourceFingerprint,
} from '@/lib/variants/versions';
import { concreteVariantLines } from './helpers';

const BOQ_FILE = 'data/hackathon/popis_Stavba_M_A_beton.xlsx';
const VARIANT_ID = 7;

/** Gives inserted rows ids, as the DB would. */
function withIds<T>(rows: T[], firstId: number): (T & { id: number })[] {
  return rows.map((r, i) => ({ ...r, id: firstId + i }));
}

/** Engine lines for a version: the concrete fixture lines, re-keyed to the version's line ids. */
async function versionLines(firstId: number, quantityFactor = 1): Promise<EngineLine[]> {
  return (await concreteVariantLines()).map((l, i) => ({ ...l, lineItemId: firstId + i, quantity: l.quantity * quantityFactor }));
}

describe('model versions: re-import', () => {
  it('creates a new version and leaves the old version\'s results intact', async () => {
    const boqBytes = new Uint8Array(readFileSync(BOQ_FILE));
    const boq = await parseBoq(boqBytes);

    // Import 1 → version 1.
    const v1 = { id: 101, variantId: VARIANT_ID, versionNumber: nextVersionNumber([]), ...sourceFingerprint({ name: 'popis.xlsx', data: boqBytes }) };
    expect(v1.versionNumber).toBe(1);
    const lines1 = withIds(lineItemRows(boq, { variantId: VARIANT_ID, modelVersionId: v1.id }, 'excel'), 1);
    const epdVersion = () => new Date('2026-01-10T08:00:00Z');
    const now = new Date('2026-01-11T00:00:00Z');
    const v1Rows = resultsToStore({ variantId: VARIANT_ID, modelVersionId: v1.id }, computeVariant(await versionLines(1)), epdVersion);
    let stored: StoredResult[] = applyLedger([], planLedger([], v1Rows, v1.id), { nextId: 1, now });
    expect(stored.length).toBeGreaterThan(0);
    const v1Snapshot = structuredClone(stored);
    const v1Total = stored.filter((r) => r.stage === 'A1-A3').reduce((a, r) => a + r.kgCo2e, 0);

    // Import 2 (revised quantities, +10 %) → version 2 with its own line items; nothing is overwritten.
    const revised = new Uint8Array([...boqBytes, 0]);
    const v2 = { id: 102, variantId: VARIANT_ID, versionNumber: nextVersionNumber([v1]), ...sourceFingerprint({ name: 'popis.xlsx', data: revised }) };
    expect(v2.versionNumber).toBe(2);
    expect(v2.sourceFileHash).not.toBe(v1.sourceFileHash);
    const lines2 = withIds(lineItemRows(boq, { variantId: VARIANT_ID, modelVersionId: v2.id }, 'excel'), 1 + lines1.length);
    expect(lines2.every((l) => l.modelVersionId === v2.id)).toBe(true);
    expect(lines1.every((l) => l.modelVersionId === v1.id)).toBe(true);
    expect(new Set([...lines1, ...lines2].map((l) => l.id)).size).toBe(lines1.length + lines2.length);

    // Recalculating version 2 (twice: the second run writes nothing) touches only version 2's results.
    const scope2 = { variantId: VARIANT_ID, modelVersionId: v2.id };
    const v2Rows = resultsToStore(scope2, computeVariant(await versionLines(1 + lines1.length, 1.1)), epdVersion);
    stored = applyLedger(stored, planLedger(stored, v2Rows, v2.id), { nextId: 1000, now });
    const second = planLedger(stored, v2Rows, v2.id);
    expect([second.insert, second.supersede]).toEqual([[], []]);
    stored = applyLedger(stored, second, { nextId: 2000, now });

    expect(stored.filter((r) => r.modelVersionId === v1.id)).toEqual(v1Snapshot);
    const v2Stored = currentResults(stored, v2.id);
    expect(v2Stored).toHaveLength(v2Rows.length);
    const v2Total = v2Stored.filter((r) => r.stage === 'A1-A3').reduce((a, r) => a + r.kgCo2e, 0);
    expect(v2Total).toBeCloseTo(v1Total * 1.1, 6);

    // The latest version is shown by default; the old one is still selectable, read-only.
    expect(pickVersion([v1, v2]).version).toBe(v2);
    expect(pickVersion([v1, v2]).isLatest).toBe(true);
    expect(pickVersion([v1, v2], 1)).toEqual({ version: v1, isLatest: false });
    expect(pickVersion([v1, v2], 9).version).toBe(v2);
    expect(pickVersion([]).version).toBeNull();
  });

  it('numbers versions after the highest existing one and fingerprints the source', () => {
    expect(nextVersionNumber([{ versionNumber: 1 }, { versionNumber: 3 }])).toBe(4);
    const boq = { name: 'a.xlsx', data: new Uint8Array([1, 2, 3]) };
    const ifc = { name: 'a.ifc', data: new Uint8Array([4, 5]) };
    expect(sourceFingerprint(boq)).toEqual(sourceFingerprint({ ...boq }));
    expect(sourceFingerprint(boq).sourceFileHash).toMatch(/^[0-9a-f]{64}$/);
    expect(sourceFingerprint(boq, ifc).sourceFileName).toBe('a.xlsx + a.ifc');
    expect(sourceFingerprint(boq, ifc).sourceFileHash).not.toBe(sourceFingerprint(boq).sourceFileHash);
    expect(sourceFingerprint(boq, ifc).sourceFileHash).not.toBe(sourceFingerprint(boq, { ...ifc, data: new Uint8Array([4, 6]) }).sourceFileHash);
  });
});

describe('model versions: GlobalId across versions', () => {
  it('finds the same element by GlobalId in two versions, each linked to its own version\'s line', async () => {
    const boq = await parseBoq(readFileSync(BOQ_FILE));
    const guids = [...new Set(boq.items.map((i) => i.ifcGlobalId).filter((g): g is string => !!g))];
    expect(guids.length).toBeGreaterThan(2);
    const [kept, removed, changed] = guids;
    const element = (globalId: string, volumeM3: number): ParsedIfcElement => {
      const first = boq.items.find((i) => i.ifcGlobalId === globalId)!;
      return { globalId, ifcType: first.elementType ?? 'IfcWall', name: null, tag: null, materialNames: [first.materialText], volumeM3, areaM2: null, storeyName: null, storeyElevation: null, materialLayers: [] };
    };

    const versions = [
      { id: 201, versionNumber: 1 },
      { id: 202, versionNumber: 2 },
    ];
    const lines1 = withIds(lineItemRows(boq, { variantId: VARIANT_ID, modelVersionId: 201 }, 'excel'), 1);
    const lines2 = withIds(lineItemRows(boq, { variantId: VARIANT_ID, modelVersionId: 202 }, 'excel'), 1001);
    // v2 of the model: one element removed, one with a changed volume.
    const els1 = withIds(ifcElementRows([element(kept, 1), element(removed, 2), element(changed, 3)], lines1, { variantId: VARIANT_ID, modelVersionId: 201 }), 1);
    const els2 = withIds(ifcElementRows([element(kept, 1), element(changed, 3.5)], lines2, { variantId: VARIANT_ID, modelVersionId: 202 }), 101);
    const all = [...els2, ...els1]; // order of storage does not matter

    const hist = elementAcrossVersions(all, versions, changed);
    expect(hist.map((h) => [h.versionNumber, h.element.volumeM3])).toEqual([[1, 3], [2, 3.5]]);
    // Each version's element links to a line item of that same version, carrying the same GlobalId.
    const line1 = lines1.find((l) => l.id === hist[0].element.lineItemId)!;
    const line2 = lines2.find((l) => l.id === hist[1].element.lineItemId)!;
    expect(line1.ifcGlobalId).toBe(changed);
    expect(line2.ifcGlobalId).toBe(changed);
    expect(line1.modelVersionId).toBe(201);
    expect(line2.modelVersionId).toBe(202);
    expect(hist.every((h) => h.element.linkMethod === 'global_id')).toBe(true);

    expect(elementAcrossVersions(all, versions, kept).map((h) => h.versionNumber)).toEqual([1, 2]);
    expect(elementAcrossVersions(all, versions, removed).map((h) => h.versionNumber)).toEqual([1]);
    expect(elementAcrossVersions(all, versions, 'no-such-guid')).toEqual([]);
  });
});
