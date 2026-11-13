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
};

export type ParsedIfc = {
  schema: string;
  projectName: string | null;
  buildingName: string | null;
  elements: ParsedIfcElement[];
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

async function getApi() {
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

    // element expressID -> material names
    const materials = new Map<number, string[]>();
    for (const relId of ids(
      api.GetLineIDsWithType(modelID, WebIFC.IFCRELASSOCIATESMATERIAL)
    )) {
      const rel = line(relId);
      const names = materialNamesOf(refId(rel.RelatingMaterial));
      for (const obj of rel.RelatedObjects ?? []) {
        const oid = refId(obj);
        if (oid === null) continue;
        materials.set(oid, [...(materials.get(oid) ?? []), ...names]);
      }
    }

    // element expressID -> base quantities
    const quantities = new Map<number, { volume: number | null; area: number | null }>();
    let hasBaseQuantities = false;
    for (const relId of ids(
      api.GetLineIDsWithType(modelID, WebIFC.IFCRELDEFINESBYPROPERTIES)
    )) {
      const rel = line(relId);
      const defId = refId(rel.RelatingPropertyDefinition);
      if (defId === null) continue;
      const def = line(defId);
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
          areaM2: q?.area ?? null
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
      entityCounts,
      hasBaseQuantities
    };
  } finally {
    api.CloseModel(modelID);
  }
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
