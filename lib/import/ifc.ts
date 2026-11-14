import path from 'node:path';
import * as WebIFC from 'web-ifc';

/**
 * IFC import: element identity + materials + base quantities.
 * Quantities used for the carbon calculation come from the bill of quantities,
 * the IFC is only used to link line items to model elements.
 */

export type ParsedIfcElement = {
  globalId: string;
  ifcType: string;
  name: string | null;
  tag: string | null;
  materialNames: string[];
  volumeM3: number | null;
  areaM2: number | null;
  /** IfcBuildingStorey the element is contained in (IfcRelContainedInSpatialStructure), if any */
  storeyName: string | null;
  /** Storey elevation in metres */
  storeyElevation: number | null;
  /**
   * Material layers from IfcMaterialLayerSetUsage / IfcMaterialLayerSet, outermost first as in the
   * model; thickness in metres. Empty when the element has no layer set.
   */
  materialLayers: ParsedMaterialLayer[];
  /** Pset_*Common.ThermalTransmittance in W/(m²·K) as stated in the model (#59); null when absent */
  thermalTransmittance?: number | null;
};

/** thermalConductivity: W/(m·K) from IfcMaterialProperties (Pset_MaterialThermal) or IFC2x3 IfcThermalMaterialProperties; null when absent */
export type ParsedMaterialLayer = { materialName: string; thicknessM: number; thermalConductivity?: number | null };

export type ParsedStorey = { globalId: string; name: string | null; elevationM: number | null };

export type ParsedIfc = {
  schema: string;
  projectName: string | null;
  buildingName: string | null;
  elements: ParsedIfcElement[];
  /** Building storeys, lowest first */
  storeys: ParsedStorey[];
  entityCounts: Record<string, number>;
  hasBaseQuantities: boolean;
};

const ELEMENT_TYPES: Record<string, number> = {
  IfcWall: WebIFC.IFCWALL,
  IfcWallStandardCase: WebIFC.IFCWALLSTANDARDCASE,
  IfcSlab: WebIFC.IFCSLAB,
  IfcColumn: WebIFC.IFCCOLUMN,
  IfcBeam: WebIFC.IFCBEAM,
  IfcWindow: WebIFC.IFCWINDOW,
  IfcDoor: WebIFC.IFCDOOR,
  IfcRoof: WebIFC.IFCROOF,
  IfcCovering: WebIFC.IFCCOVERING,
  IfcFooting: WebIFC.IFCFOOTING,
  IfcStair: WebIFC.IFCSTAIR,
  IfcRailing: WebIFC.IFCRAILING,
  IfcPlate: WebIFC.IFCPLATE,
  IfcMember: WebIFC.IFCMEMBER,
  IfcPile: WebIFC.IFCPILE,
  IfcBuildingElementProxy: WebIFC.IFCBUILDINGELEMENTPROXY
};

const COUNTED_TYPES: Record<string, number> = {
  ...ELEMENT_TYPES,
  IfcOpeningElement: WebIFC.IFCOPENINGELEMENT,
  IfcMaterial: WebIFC.IFCMATERIAL,
  IfcMaterialLayerSet: WebIFC.IFCMATERIALLAYERSET,
  IfcMaterialConstituentSet: WebIFC.IFCMATERIALCONSTITUENTSET,
  IfcRelAssociatesMaterial: WebIFC.IFCRELASSOCIATESMATERIAL,
  IfcElementQuantity: WebIFC.IFCELEMENTQUANTITY,
  IfcPropertySet: WebIFC.IFCPROPERTYSET,
  IfcBuildingStorey: WebIFC.IFCBUILDINGSTOREY
};

let apiPromise: Promise<WebIFC.IfcAPI> | null = null;

/** web-ifc needs its .wasm resolvable at runtime; we point it at node_modules explicitly. */
function wasmDir() {
  return (
    process.env.WEB_IFC_WASM_DIR ??
    path.join(process.cwd(), 'node_modules', 'web-ifc') + path.sep
  );
}

export async function getApi() {
  if (!apiPromise) {
    apiPromise = (async () => {
      const api = new WebIFC.IfcAPI();
      api.SetWasmPath(wasmDir(), true);
      await api.Init(undefined, true);
      return api;
    })().catch((e) => {
      apiPromise = null;
      throw e;
    });
  }
  return apiPromise;
}

function val(x: any): any {
  if (x === null || x === undefined) return null;
  if (typeof x === 'object' && 'value' in x) return x.value;
  return x;
}

function ids(vec: { size(): number; get(i: number): number }): number[] {
  const out: number[] = [];
  for (let i = 0; i < vec.size(); i++) out.push(vec.get(i));
  return out;
}

function refId(x: any): number | null {
  if (x === null || x === undefined) return null;
  if (typeof x === 'number') return x;
  if (typeof x === 'object' && typeof x.value === 'number') return x.value;
  if (typeof x === 'object' && typeof x.expressID === 'number') return x.expressID;
  return null;
}

/** Decode IFC STEP string escapes such as \X2\017E\X0\ (web-ifc leaves them in). */
export function decodeIfcString(s: string | null): string | null {
  if (s === null) return null;
  return s
    .replace(/\\X2\\([0-9A-F]+)\\X0\\/gi, (_, hex: string) => {
      let out = '';
      for (let i = 0; i < hex.length; i += 4) {
        out += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
      }
      return out;
    })
    .replace(/\\X\\([0-9A-F]{2})/gi, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16))
    )
    .replace(/\\S\\(.)/g, (_, c: string) =>
      String.fromCharCode(c.charCodeAt(0) + 128)
    );
}

const SI_PREFIX: Record<string, number> = { KILO: 1e3, HECTO: 1e2, DECA: 1e1, DECI: 1e-1, CENTI: 1e-2, MILLI: 1e-3, MICRO: 1e-6 };

/** Metres per model length unit (SI length unit of the project; 1 if none or not SI). */
function lengthScale(api: WebIFC.IfcAPI, modelID: number): number {
  for (const id of ids(api.GetLineIDsWithType(modelID, WebIFC.IFCSIUNIT))) {
    const u = api.GetLine(modelID, id, false);
    if (val(u.UnitType) !== 'LENGTHUNIT') continue;
    const prefix = val(u.Prefix);
    return prefix ? SI_PREFIX[String(prefix)] ?? 1 : 1;
  }
  return 1;
}

function readStoreys(api: WebIFC.IfcAPI, modelID: number) {
  const scale = lengthScale(api, modelID);
  const out = ids(api.GetLineIDsWithType(modelID, WebIFC.IFCBUILDINGSTOREY)).map((expressId) => {
    const s = api.GetLine(modelID, expressId, false);
    const elev = val(s.Elevation);
    return {
      expressId,
      globalId: String(val(s.GlobalId)),
      name: decodeIfcString(val(s.Name)) ?? decodeIfcString(val(s.LongName)),
      elevationM: typeof elev === 'number' ? Math.round(elev * scale * 1e6) / 1e6 : null,
    };
  });
  return out.sort((a, b) => (a.elevationM ?? Infinity) - (b.elevationM ?? Infinity));
}

/**
 * Resolves the storey an element belongs to. Direct containment (IfcRelContainedInSpatialStructure)
 * first; elements contained in a space or decomposed from another element (IfcRelAggregates /
 * IfcRelNests, e.g. stair flights) inherit the storey of their parent.
 */
function storeyResolver(api: WebIFC.IfcAPI, modelID: number, storeyIds: Set<number>) {
  const parent = new Map<number, number>();
  for (const relId of ids(api.GetLineIDsWithType(modelID, WebIFC.IFCRELCONTAINEDINSPATIALSTRUCTURE))) {
    const rel = api.GetLine(modelID, relId, false);
    const structure = refId(rel.RelatingStructure);
    if (structure === null) continue;
    for (const el of rel.RelatedElements ?? []) {
      const eid = refId(el);
      if (eid !== null) parent.set(eid, structure);
    }
  }
  for (const type of [WebIFC.IFCRELAGGREGATES, WebIFC.IFCRELNESTS]) {
    for (const relId of ids(api.GetLineIDsWithType(modelID, type))) {
      const rel = api.GetLine(modelID, relId, false);
      const whole = refId(rel.RelatingObject);
      if (whole === null) continue;
      for (const part of rel.RelatedObjects ?? []) {
        const pid = refId(part);
        if (pid !== null && !parent.has(pid)) parent.set(pid, whole);
      }
    }
  }
  return (id: number): number | null => {
    let cur: number | undefined = id;
    for (let depth = 0; cur !== undefined && depth < 16; depth++) {
      if (storeyIds.has(cur)) return cur;
      cur = parent.get(cur);
    }
    return null;
  };
}

export async function parseIfc(data: Uint8Array): Promise<ParsedIfc> {
  const api = await getApi();
  const modelID = api.OpenModel(data);
  try {
    const line = (id: number) => api.GetLine(modelID, id, false);

    const entityCounts: Record<string, number> = {};
    for (const [name, type] of Object.entries(COUNTED_TYPES)) {
      const n = api.GetLineIDsWithType(modelID, type).size();
      if (n > 0) entityCounts[name] = n;
    }

    const materialNamesOf = (id: number | null, depth = 0): string[] => {
      if (id === null || depth > 4) return [];
      const m = line(id);
      switch (m.type) {
        case WebIFC.IFCMATERIAL:
          return [decodeIfcString(val(m.Name)) ?? ''].filter(Boolean);
        case WebIFC.IFCMATERIALLAYER:
          return materialNamesOf(refId(m.Material), depth + 1);
        case WebIFC.IFCMATERIALLAYERSET:
          return (m.MaterialLayers ?? []).flatMap((l: any) =>
            materialNamesOf(refId(l), depth + 1)
          );
        case WebIFC.IFCMATERIALLAYERSETUSAGE:
          return materialNamesOf(refId(m.ForLayerSet), depth + 1);
        case WebIFC.IFCMATERIALCONSTITUENT:
          return materialNamesOf(refId(m.Material), depth + 1);
        case WebIFC.IFCMATERIALCONSTITUENTSET:
          return (m.MaterialConstituents ?? []).flatMap((c: any) =>
            materialNamesOf(refId(c), depth + 1)
          );
        case WebIFC.IFCMATERIALLIST:
          return (m.Materials ?? []).flatMap((c: any) =>
            materialNamesOf(refId(c), depth + 1)
          );
        default:
          return [];
      }
    };

    const scale = lengthScale(api, modelID);
    const conductivity = readThermalConductivity(api, modelID, line);
    /** Layers of an IfcMaterialLayerSetUsage or IfcMaterialLayerSet (null for other material kinds). */
    const layersOf = (id: number | null): ParsedMaterialLayer[] | null => {
      if (id === null) return null;
      const m = line(id);
      if (m.type === WebIFC.IFCMATERIALLAYERSETUSAGE) return layersOf(refId(m.ForLayerSet));
      if (m.type !== WebIFC.IFCMATERIALLAYERSET) return null;
      return (m.MaterialLayers ?? []).flatMap((ref: any): ParsedMaterialLayer[] => {
        const lid = refId(ref);
        if (lid === null) return [];
        const l = line(lid);
        const t = val(l.LayerThickness);
        if (typeof t !== 'number' || !Number.isFinite(t)) return [];
        const materialId = refId(l.Material);
        const materialName = materialNamesOf(materialId)[0] ?? decodeIfcString(val(l.Name)) ?? '';
        return [{ materialName, thicknessM: Math.round(t * scale * 1e9) / 1e9, thermalConductivity: materialId === null ? null : (conductivity.get(materialId) ?? null) }];
      });
    };

    // element expressID -> material names
    const materials = new Map<number, string[]>();
    const layerSets = new Map<number, ParsedMaterialLayer[]>();
    for (const relId of ids(
      api.GetLineIDsWithType(modelID, WebIFC.IFCRELASSOCIATESMATERIAL)
    )) {
      const rel = line(relId);
      const names = materialNamesOf(refId(rel.RelatingMaterial));
      const layers = layersOf(refId(rel.RelatingMaterial));
      for (const obj of rel.RelatedObjects ?? []) {
        const oid = refId(obj);
        if (oid === null) continue;
        materials.set(oid, [...(materials.get(oid) ?? []), ...names]);
        if (layers?.length && !layerSets.has(oid)) layerSets.set(oid, layers);
      }
    }

    // element expressID -> base quantities
    const quantities = new Map<number, { volume: number | null; area: number | null }>();
    const uValues = new Map<number, number>();
    let hasBaseQuantities = false;
    for (const relId of ids(
      api.GetLineIDsWithType(modelID, WebIFC.IFCRELDEFINESBYPROPERTIES)
    )) {
      const rel = line(relId);
      const defId = refId(rel.RelatingPropertyDefinition);
      if (defId === null) continue;
      const def = line(defId);
      if (def.type === WebIFC.IFCPROPERTYSET) {
        const u = singleValue(def, 'ThermalTransmittance', line);
        if (u !== null) for (const obj of rel.RelatedObjects ?? []) { const oid = refId(obj); if (oid !== null) uValues.set(oid, u); }
        continue;
      }
      if (def.type !== WebIFC.IFCELEMENTQUANTITY) continue;
      const qtoName = String(val(def.Name) ?? '');
      if (!/^Qto_.*BaseQuantities$/.test(qtoName)) continue;
      hasBaseQuantities = true;
      const q: Record<string, number> = {};
      for (const qref of def.Quantities ?? []) {
        const qid = refId(qref);
        if (qid === null) continue;
        const ql = line(qid);
        const n = String(val(ql.Name) ?? '');
        const v =
          val(ql.VolumeValue) ?? val(ql.AreaValue) ?? val(ql.LengthValue);
        if (typeof v === 'number') q[n] = v;
      }
      const volume = q.NetVolume ?? q.GrossVolume ?? null;
      const area = q.NetArea ?? q.NetSideArea ?? q.Area ?? q.GrossArea ?? null;
      for (const obj of rel.RelatedObjects ?? []) {
        const oid = refId(obj);
        if (oid !== null) quantities.set(oid, { volume, area });
      }
    }

    const storeys = readStoreys(api, modelID);
    const storeyOf = storeyResolver(api, modelID, new Set(storeys.map((s) => s.expressId)));
    const storeyById = new Map(storeys.map((s) => [s.expressId, s]));

    const elements: ParsedIfcElement[] = [];
    for (const [ifcType, type] of Object.entries(ELEMENT_TYPES)) {
      for (const id of ids(api.GetLineIDsWithType(modelID, type))) {
        const el = line(id);
        const q = quantities.get(id);
        elements.push({
          globalId: String(val(el.GlobalId)),
          ifcType,
          name: decodeIfcString(val(el.Name)),
          tag: decodeIfcString(val(el.Tag)),
          materialNames: [...new Set(materials.get(id) ?? [])],
          volumeM3: q?.volume ?? null,
          areaM2: q?.area ?? null,
          storeyName: storeyById.get(storeyOf(id) ?? -1)?.name ?? null,
          storeyElevation: storeyById.get(storeyOf(id) ?? -1)?.elevationM ?? null,
          materialLayers: layerSets.get(id) ?? [],
          thermalTransmittance: uValues.get(id) ?? null
        });
      }
    }
    elements.sort((a, b) =>
      a.ifcType === b.ifcType
        ? (a.tag ?? '').localeCompare(b.tag ?? '')
        : a.ifcType.localeCompare(b.ifcType)
    );

    const first = (type: number) => {
      const v = api.GetLineIDsWithType(modelID, type);
      return v.size() ? decodeIfcString(val(line(v.get(0)).Name)) : null;
    };

    return {
      schema: api.GetModelSchema(modelID),
      projectName: first(WebIFC.IFCPROJECT),
      buildingName: first(WebIFC.IFCBUILDING),
      elements,
      storeys: storeys.map(({ globalId, name, elevationM }) => ({ globalId, name, elevationM })),
      entityCounts,
      hasBaseQuantities
    };
  } finally {
    api.CloseModel(modelID);
  }
}

/** Positive finite number of an IfcPropertySingleValue called `name` in a property set, else null. */
function singleValue(pset: any, name: string, line: (id: number) => any): number | null {
  for (const ref of pset.HasProperties ?? pset.Properties ?? []) {
    const id = refId(ref);
    if (id === null) continue;
    const p = line(id);
    if (String(val(p.Name) ?? '') !== name) continue;
    const v = val(p.NominalValue);
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
  }
  return null;
}

/**
 * Thermal conductivity per IfcMaterial expressID (#59): IFC4 IfcMaterialProperties
 * (Pset_MaterialThermal.ThermalConductivity) and IFC2x3 IfcThermalMaterialProperties. Missing types
 * in the model's schema are skipped; nothing is guessed.
 */
function readThermalConductivity(api: WebIFC.IfcAPI, modelID: number, line: (id: number) => any): Map<number, number> {
  const out = new Map<number, number>();
  const types = WebIFC as unknown as Record<string, number | undefined>;
  const scan = (type: number | undefined, read: (p: any) => number | null) => {
    if (type === undefined) return;
    let found: number[] = [];
    try { found = ids(api.GetLineIDsWithType(modelID, type)); } catch { return; }
    for (const id of found) {
      try {
        const p = line(id);
        const material = refId(p.Material);
        const k = read(p);
        if (material !== null && k !== null) out.set(material, k);
      } catch { /* unreadable entity: ignore */ }
    }
  };
  scan(types.IFCMATERIALPROPERTIES, (p) => singleValue(p, 'ThermalConductivity', line));
  scan(types.IFCTHERMALMATERIALPROPERTIES, (p) => {
    const v = val(p.ThermalConductivity);
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
  });
  return out;
}

export type ModelMesh = {
  globalId: string;
  ifcType: string;
  /** default colour from the model, RGBA 0..1 */
  color: [number, number, number, number];
  /** xyz triples in metres, Y up, model centred near the origin */
  positions: number[];
  indices: number[];
};

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Triangulated geometry per building element, for the 3D viewer. */
export async function extractGeometry(data: Uint8Array): Promise<ModelMesh[]> {
  const api = await getApi();
  const modelID = api.OpenModel(data, { COORDINATE_TO_ORIGIN: true });
  try {
    const byId = new Map<number, ModelMesh>();
    api.StreamAllMeshes(modelID, (mesh) => {
      const el = api.GetLine(modelID, mesh.expressID, false);
      const globalId = el?.GlobalId ? String(val(el.GlobalId)) : `#${mesh.expressID}`;
      let out = byId.get(mesh.expressID);
      for (let i = 0; i < mesh.geometries.size(); i++) {
        const pg = mesh.geometries.get(i);
        const geom = api.GetGeometry(modelID, pg.geometryExpressID);
        const verts = api.GetVertexArray(geom.GetVertexData(), geom.GetVertexDataSize());
        const idx = api.GetIndexArray(geom.GetIndexData(), geom.GetIndexDataSize());
        const m = pg.flatTransformation; // 4x4, column-major
        if (!out) {
          out = {
            globalId,
            ifcType: api.GetNameFromTypeCode(el.type),
            color: [pg.color.x, pg.color.y, pg.color.z, pg.color.w],
            positions: [],
            indices: [],
          };
          byId.set(mesh.expressID, out);
        }
        const offset = out.positions.length / 3;
        for (let v = 0; v < verts.length; v += 6) {
          const x = verts[v], y = verts[v + 1], z = verts[v + 2];
          out.positions.push(
            r3(m[0] * x + m[4] * y + m[8] * z + m[12]),
            r3(m[1] * x + m[5] * y + m[9] * z + m[13]),
            r3(m[2] * x + m[6] * y + m[10] * z + m[14])
          );
        }
        for (let k = 0; k < idx.length; k++) out.indices.push(idx[k] + offset);
        geom.delete();
      }
    });
    return [...byId.values()];
  } finally {
    api.CloseModel(modelID);
  }
}
