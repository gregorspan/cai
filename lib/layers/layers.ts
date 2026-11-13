/**
 * Element and layer rows (issue #2). Pure, DB-free and tested: every layer quantity is computed
 * here. The LLM (`split_layers`) only proposes which materials and which of the thicknesses already
 * written in the row form the build-up; it never produces a number that is used as-is.
 */
import { balance } from '@/lib/calc/storeys';
import type { CanonicalUnit } from '@/lib/calc/units';
import type { ParsedMaterialLayer } from '@/lib/import/ifc';
import type { QuantitySource } from '@/lib/import/quantity-source';

export type LayerDraft = {
  layerIndex: number;
  materialText: string;
  thicknessM: number | null;
  quantity: number;
  unit: CanonicalUnit;
  ifcElementGlobalId: string | null;
  source: QuantitySource;
};

export type LayerOutcome = { ok: true; layers: LayerDraft[]; warnings: string[] } | { ok: false; reason: string };

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------------------
// IFC: IfcMaterialLayerSetUsage / IfcMaterialLayerSet
// ---------------------------------------------------------------------------

/** IFC element types whose layer sets are turned into layer rows. */
export const LAYERED_IFC_TYPES = ['IfcWall', 'IfcWallStandardCase', 'IfcSlab', 'IfcRoof'] as const;

export type LayeredElement = {
  globalId: string;
  ifcType: string;
  areaM2: number | null;
  materialLayers: ParsedMaterialLayer[];
};

/** Layers of one IFC element: quantity = element area × layer thickness (m³). */
export function ifcElementLayers(el: LayeredElement): LayerOutcome {
  if (!(LAYERED_IFC_TYPES as readonly string[]).includes(el.ifcType)) return { ok: false, reason: `${el.ifcType} is not a wall, slab or roof` };
  if (el.materialLayers.length < 2) return { ok: false, reason: 'no layer set with two or more layers' };
  if (el.areaM2 === null || !Number.isFinite(el.areaM2) || el.areaM2 <= 0) return { ok: false, reason: 'element has no area in its base quantities' };
  const bad = el.materialLayers.find((l) => !(l.thicknessM > 0));
  if (bad) return { ok: false, reason: `layer "${bad.materialName}" has no positive thickness` };
  return {
    ok: true,
    warnings: [],
    layers: el.materialLayers.map((l, i) => ({
      layerIndex: i + 1,
      materialText: l.materialName,
      thicknessM: l.thicknessM,
      quantity: el.areaM2! * l.thicknessM,
      unit: 'm3',
      ifcElementGlobalId: el.globalId,
      source: 'ifc',
    })),
  };
}

/**
 * Which line items get IFC layers. A line gets its element's layers only when it is the only line
 * naming that element by GlobalId: a BOQ that already lists one row per layer (several rows with
 * the same GlobalId, as in the hackathon files) is already split and is left alone, so nothing is
 * counted twice.
 */
export function ifcLayersForLines(
  lines: { id: number; ifcGlobalId: string | null }[],
  elements: LayeredElement[]
): Map<number, LayerDraft[]> {
  const linesByGuid = new Map<string, number[]>();
  for (const l of lines) if (l.ifcGlobalId) linesByGuid.set(l.ifcGlobalId, [...(linesByGuid.get(l.ifcGlobalId) ?? []), l.id]);
  const out = new Map<number, LayerDraft[]>();
  for (const el of elements) {
    const ids = linesByGuid.get(el.globalId);
    if (!ids || ids.length !== 1 || out.has(ids[0])) continue;
    const res = ifcElementLayers(el);
    if (res.ok) out.set(ids[0], res.layers);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Excel build-up rows ("AB 20 cm + EPS 15 cm + omet 2 cm")
// ---------------------------------------------------------------------------

const THICKNESS_RE = /(\d+(?:[.,]\d+)?)\s*(mm|cm|m)(?![a-zžšč²³0-9])/gi;
const FACTOR: Record<string, number> = { mm: 0.001, cm: 0.01, m: 1 };

const toM = (num: string, unit: string) => Math.round(Number(num.replace(',', '.')) * FACTOR[unit.toLowerCase()] * 1e9) / 1e9;

/** All thicknesses written in a text, in metres, in order ("AB 20 cm + EPS 150 mm" → [0.2, 0.15]). */
export function thicknessesIn(text: string): number[] {
  return [...text.matchAll(THICKNESS_RE)].map((m) => toM(m[1], m[2])).filter((t) => t > 0);
}

/** A single thickness such as "20 cm", "2,5cm", "150 mm" or "0.02 m"; null if there is not exactly one. */
export function parseThicknessM(text: string): number | null {
  const all = thicknessesIn(text);
  return all.length === 1 ? all[0] : null;
}

/** Text a build-up row's layers must come from (material first, then description). */
export function buildUpText(line: { materialText: string; description: string }): string {
  return line.materialText === line.description ? line.materialText : `${line.materialText}\n${line.description}`;
}

/** A row describes a build-up when it names two or more layers with thicknesses. */
export function looksLikeBuildUp(text: string): boolean {
  return thicknessesIn(text).length >= 2;
}

export type ProposedLayer = { material_text: string; thickness_text: string };

/**
 * Turns the LLM's proposed split of a build-up row into layer rows. Checks first: every proposed
 * thickness must parse and must be one written in the row (each used once), so the model cannot
 * invent a number. Quantities:
 *   - row in m²: layer volume = area × layer thickness (m³)
 *   - row in m³: the volume is split in proportion to the layer thicknesses (sums back exactly)
 * Other units cannot be split by thickness.
 */
export function buildUpLayers(
  line: { quantity: number; unit: CanonicalUnit; thicknessM?: number | null },
  rowText: string,
  proposed: ProposedLayer[]
): LayerOutcome {
  if (proposed.length < 2) return { ok: false, reason: 'the proposal has fewer than two layers' };
  if (!Number.isFinite(line.quantity) || line.quantity <= 0) return { ok: false, reason: 'the row has no positive quantity' };
  if (line.unit !== 'm2' && line.unit !== 'm3') return { ok: false, reason: `a quantity in ${line.unit} cannot be split by layer thickness` };

  const available = thicknessesIn(rowText);
  const thicknesses: number[] = [];
  for (const p of proposed) {
    if (!p.material_text.trim()) return { ok: false, reason: 'a proposed layer has no material' };
    const t = parseThicknessM(p.thickness_text);
    if (t === null) return { ok: false, reason: `"${p.thickness_text}" is not a single thickness` };
    const at = available.indexOf(t);
    if (at < 0) return { ok: false, reason: `thickness "${p.thickness_text}" is not written in the row` };
    available.splice(at, 1);
    thicknesses.push(t);
  }

  const total = sum(thicknesses);
  const warnings: string[] = [];
  if (line.thicknessM && Math.abs(line.thicknessM - total) > 1e-6) {
    warnings.push(`layer thicknesses add up to ${+total.toFixed(6)} m, the row states ${line.thicknessM} m`);
  }
  const quantities =
    line.unit === 'm2'
      ? thicknesses.map((t) => line.quantity * t)
      : balance(thicknesses.map((t) => (line.quantity * t) / total), line.quantity);
  return {
    ok: true,
    warnings,
    layers: proposed.map((p, i) => ({
      layerIndex: i + 1,
      materialText: p.material_text.trim(),
      thicknessM: thicknesses[i],
      quantity: quantities[i],
      unit: 'm3',
      ifcElementGlobalId: null,
      source: 'excel',
    })),
  };
}
