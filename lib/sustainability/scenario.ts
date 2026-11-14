/**
 * Builds a Scenario from an engine result, the version's line items and IFC elements. Pure and
 * DB-free so it can be tested; lib/sustainability/load.ts feeds it from the database.
 */
import type { LineResult, VariantResult } from '@/lib/calc/engine';
import { serviceLifeCategory, type EnergyInput } from '@/lib/calc/wholelife';
import type { VariantInputs } from './inputs';
import { elementRole, materialClass, mergeBuildUps, type BuildUp, type BuildUpLayer } from './thermal';
import type { Scenario, ScenarioMaterial } from './types';

/** Mass in kg from the line's own quantity, unit, thickness and density; null when it does not convert. */
export function lineMassKg(l: Pick<LineResult, 'quantity' | 'unit' | 'thicknessM' | 'densityKgM3'>): number | null {
  const d = l.densityKgM3;
  switch (l.unit) {
    case 'kg':
      return l.quantity;
    case 't':
      return l.quantity * 1000;
    case 'm3':
      return d ? l.quantity * d : null;
    case 'm2':
      return d && l.thicknessM ? l.quantity * l.thicknessM * d : null;
    default:
      return null;
  }
}

export function materialsFromResult(result: Pick<VariantResult, 'lines'>): ScenarioMaterial[] {
  const map = new Map<string, ScenarioMaterial>();
  const units = result.lines.filter((l) => l.included).flatMap((l) => (l.layers?.length ? l.layers.filter((x) => x.included).map((x) => ({ ...x, elementType: l.elementType })) : [l]));
  for (const l of units) {
    const cat = serviceLifeCategory(l);
    const mass = lineMassKg(l);
    const cur = map.get(l.materialText) ?? {
      materialText: l.materialText,
      cls: materialClass(l.materialText),
      massKg: 0,
      a1a3Kg: 0,
      declaresD: false,
      declaresC: false,
      epdName: l.epd?.productName ?? null,
      serviceLifeYears: cat.years,
      serviceLifeSource: cat.source,
      lines: 0,
    };
    cur.massKg = cur.massKg === null || mass === null ? null : cur.massKg + mass;
    cur.a1a3Kg += l.a1a3 ?? 0;
    cur.declaresD ||= l.declaredStages.includes('D');
    cur.declaresC ||= l.declaredStages.some((s) => s.startsWith('C'));
    cur.lines += 1;
    map.set(l.materialText, cur);
  }
  return [...map.values()].sort((a, b) => b.a1a3Kg - a.a1a3Kg);
}

export type BuildUpLine = { materialText: string; description: string; elementType: string | null; ifcGlobalId: string | null; thicknessM: number | null; densityKgM3: number | null; quantity: number; unit: string; rowIndex: number };
export type BuildUpElement = {
  globalId: string;
  ifcType: string;
  name: string | null;
  areaM2: number | null;
  thermalTransmittance: number | null;
  materialLayers: { materialName: string; thicknessM: number; thermalConductivity: number | null }[] | null;
};

/**
 * Envelope build-ups (external walls, roof, ground floor): from the IFC layer set when the model
 * has one, else from bill-of-quantities rows that share a GlobalId and state a thickness (one row
 * per layer). Internal elements are skipped: U-values matter for the thermal envelope.
 */
export function buildUpsFrom(lines: BuildUpLine[], elements: BuildUpElement[]): BuildUp[] {
  const density = new Map<string, number>();
  for (const l of lines) if (l.densityKgM3 && !density.has(l.materialText)) density.set(l.materialText, l.densityKgM3);
  const byGuid = new Map(elements.map((e) => [e.globalId, e]));
  const items: Omit<BuildUp, 'key' | 'count'>[] = [];
  const done = new Set<string>();
  for (const e of elements) {
    if (!e.materialLayers || e.materialLayers.length < 2) continue;
    const role = elementRole(e.ifcType, e.name ?? '');
    if (role === 'internal' || role === 'other') continue;
    done.add(e.globalId);
    items.push({
      name: e.name ?? e.ifcType,
      ifcType: e.ifcType,
      role,
      layers: e.materialLayers.map((l): BuildUpLayer => ({ material: l.materialName, thicknessM: l.thicknessM, ifcLambda: l.thermalConductivity, densityKgM3: density.get(l.materialName) ?? null })),
      ifcU: e.thermalTransmittance,
      areaM2: e.areaM2,
      source: 'ifc',
    });
  }
  const groups = new Map<string, BuildUpLine[]>();
  for (const l of lines) {
    if (!l.ifcGlobalId || done.has(l.ifcGlobalId) || !(l.thicknessM && l.thicknessM > 0)) continue;
    groups.set(l.ifcGlobalId, [...(groups.get(l.ifcGlobalId) ?? []), l]);
  }
  for (const [guid, ls] of groups) {
    if (ls.length < 2) continue;
    ls.sort((a, b) => a.rowIndex - b.rowIndex);
    const el = byGuid.get(guid);
    const ifcType = el?.ifcType ?? ls[0].elementType ?? '';
    const name = el?.name ?? ls[0].description;
    const role = elementRole(ifcType, `${name} ${ls[0].description}`);
    if (role === 'internal' || role === 'other') continue;
    const first = ls[0];
    const area = el?.areaM2 ?? (first.unit === 'm3' ? first.quantity / first.thicknessM! : first.unit === 'm2' ? first.quantity : null);
    items.push({
      name,
      ifcType,
      role,
      layers: ls.map((l) => ({ material: l.materialText, thicknessM: l.thicknessM!, ifcLambda: null, densityKgM3: l.densityKgM3 })),
      ifcU: el?.thermalTransmittance ?? null,
      areaM2: area,
      source: 'boq',
    });
  }
  return mergeBuildUps(items);
}

export function buildScenario(args: {
  id: number;
  name: string;
  result: VariantResult;
  lines: BuildUpLine[];
  elements: BuildUpElement[];
  energy: EnergyInput[];
  inputs: VariantInputs;
}): Scenario {
  const r = args.result;
  const sl = r.coverage.stageLines;
  return {
    id: args.id,
    name: args.name,
    totals: {
      a1a3: r.totals['A1-A3'],
      construction: r.byStageGroup.construction,
      use: r.byStageGroup.use,
      eol: r.byStageGroup.eol,
      aToC: r.totals['A-C_declared'],
      d: r.totals.D,
      perM2A1A3: r.totals.perM2A1A3,
      perM2AToC: r.totals.perM2AToC,
    },
    declared: {
      product: sl['A1-A3'] > 0,
      construction: sl.A4 > 0 || sl.A5 > 0,
      use: ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7'].some((s) => sl[s as keyof typeof sl] > 0),
      eol: sl.C1 > 0 || sl.C2 > 0 || sl.C3 > 0 || sl.C4 > 0,
      d: sl.D > 0,
    },
    coveragePct: r.coverage.pctIncluded,
    linesTotal: r.coverage.linesTotal,
    linesIncluded: r.coverage.linesIncluded,
    materials: materialsFromResult(r),
    buildUps: buildUpsFrom(args.lines, args.elements),
    energy: args.energy,
    inputs: args.inputs,
  };
}
