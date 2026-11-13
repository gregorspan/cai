import { createHash } from 'node:crypto';
import * as WebIFC from 'web-ifc';
import { decodeIfcString, getApi } from '@/lib/import/ifc';
import { PASSPORT_PSET, type PassportElement } from './passport';

/**
 * Writes `Pset_CarbonArchitect` into an IFC-SPF file (issue #10).
 *
 * web-ifc reads the model (schema, GlobalId → express id, owner history, highest express id);
 * the new entities are then appended as STEP lines just before the DATA section's `ENDSEC;`.
 * Every original byte is kept as it was, so geometry, placements and existing property sets are
 * unchanged by construction (docs/DECISIONS.md, "Carbon passport IFC export").
 */

export type PassportWriteResult = {
  data: Uint8Array;
  /** elements that received the property set */
  written: number;
  /** GlobalIds from the receipt that are not in this model */
  missing: string[];
};

const IFC_GUID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';

/** Deterministic 22-character IFC GlobalId (compressed 128-bit GUID) derived from `seed`. */
export function ifcGuidFromSeed(seed: string): string {
  let n = BigInt('0x' + createHash('sha256').update(seed, 'utf8').digest('hex').slice(0, 32));
  const out: string[] = [];
  for (let i = 0; i < 22; i++) {
    out.push(IFC_GUID_CHARS[Number(n & 63n)]);
    n >>= 6n;
  }
  return out.reverse().join('');
}

/** STEP string literal: quotes and backslashes escaped, anything outside printable ASCII as \X2\…\X0\. */
export function stepString(s: string): string {
  let out = '';
  let wide = '';
  const flush = () => {
    if (wide) out += `\\X2\\${wide}\\X0\\`;
    wide = '';
  };
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x20 && c <= 0x7e) {
      flush();
      const ch = s[i];
      out += ch === "'" ? "''" : ch === '\\' ? '\\\\' : ch;
    } else {
      wide += c.toString(16).toUpperCase().padStart(4, '0');
    }
  }
  flush();
  return `'${out}'`;
}

/** STEP REAL literal at full double precision (always has a decimal point, upper-case exponent). */
export function stepReal(n: number): string {
  if (!Number.isFinite(n)) throw new Error(`Cannot write non-finite number ${n} to IFC`);
  const s = String(n).toUpperCase();
  const [mant, exp] = s.split('E');
  const m = mant.includes('.') ? mant : `${mant}.`;
  return exp === undefined ? m : `${m}E${exp}`;
}

type Value = { kind: 'real'; v: number } | { kind: 'label' | 'text' | 'identifier'; v: string };

const valueLiteral = (x: Value) =>
  x.kind === 'real'
    ? `IFCREAL(${stepReal(x.v)})`
    : `${x.kind === 'label' ? 'IFCLABEL' : x.kind === 'text' ? 'IFCTEXT' : 'IFCIDENTIFIER'}(${stepString(x.v)})`;

const KG = 'kg CO2e';

/** Property name → value, description; absent values are left out (not declared is not zero). */
function properties(e: PassportElement): [string, Value, string | null][] {
  const out: [string, Value | null, string | null][] = [
    ['GWP_A1A3', e.gwpA1A3 === null ? null : { kind: 'real', v: e.gwpA1A3 }, `${KG}, modules A1-A3`],
    ['GWP_A_C', e.gwpAC === null ? null : { kind: 'real', v: e.gwpAC }, `${KG}, declared modules A1-C4 (D excluded)`],
    ['GWP_D', e.gwpD === null ? null : { kind: 'real', v: e.gwpD }, `${KG}, module D (benefits beyond the system boundary)`],
    ['EPD_Name', { kind: 'label', v: e.epdName }, null],
    ['EPD_Source', { kind: 'label', v: e.epdSource }, null],
    ['EPD_Url', e.epdUrl === null ? null : { kind: 'text', v: e.epdUrl }, null],
    ['MatchConfidence', { kind: 'real', v: e.matchConfidence }, 'lowest EPD match confidence of the element (0-1)'],
    ['ReceiptSha256', { kind: 'identifier', v: e.receiptSha256 }, 'sha256 of the carbon receipt these values come from'],
    ['CalcVersion', { kind: 'label', v: e.calcVersion }, null],
  ];
  return out.filter((p): p is [string, Value, string | null] => p[1] !== null);
}

/** Position of the DATA section's closing `ENDSEC;` (the last one before END-ISO-10303-21). */
function dataEnd(text: string): number {
  const end = text.lastIndexOf('END-ISO-10303-21');
  const idx = text.lastIndexOf('ENDSEC;', end === -1 ? undefined : end);
  if (idx === -1 || text.lastIndexOf('DATA;', idx) === -1) throw new Error('Not an IFC-SPF file: no DATA section');
  return idx;
}

function val(x: unknown): unknown {
  return x !== null && typeof x === 'object' && 'value' in x ? (x as { value: unknown }).value : x;
}

/** Adds `Pset_CarbonArchitect` to every element of `passport` found in the model. */
export async function writeCarbonPassport(ifc: Uint8Array, passport: PassportElement[]): Promise<PassportWriteResult> {
  const api = await getApi();
  const modelID = api.OpenModel(ifc);
  let maxId: number;
  let ownerHistory: number | null;
  let schema: string;
  const byGuid = new Map<string, number>();
  try {
    schema = api.GetModelSchema(modelID);
    maxId = api.GetMaxExpressID(modelID);
    const oh = api.GetLineIDsWithType(modelID, WebIFC.IFCOWNERHISTORY);
    ownerHistory = oh.size() ? oh.get(0) : null;
    const products = api.GetLineIDsWithType(modelID, WebIFC.IFCPRODUCT, true);
    for (let i = 0; i < products.size(); i++) {
      const id = products.get(i);
      const g = val(api.GetLine(modelID, id, false).GlobalId);
      if (typeof g === 'string') byGuid.set(g, id);
    }
  } finally {
    api.CloseModel(modelID);
  }
  if (ownerHistory === null && /^IFC2X3/i.test(schema))
    throw new Error('IFC2X3 model without IfcOwnerHistory: cannot add property sets');
  const owner = ownerHistory === null ? '$' : `#${ownerHistory}`;

  // STEP files are 7-bit ASCII; latin1 maps every byte to one char and back, so nothing changes.
  const text = Buffer.from(ifc).toString('latin1');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines: string[] = [];
  let next = maxId;
  const missing: string[] = [];
  let written = 0;
  for (const e of passport) {
    const elementId = byGuid.get(e.globalId);
    if (elementId === undefined) {
      missing.push(e.globalId);
      continue;
    }
    const propIds: number[] = [];
    for (const [name, value, description] of properties(e)) {
      const id = ++next;
      propIds.push(id);
      lines.push(
        `#${id}=IFCPROPERTYSINGLEVALUE(${stepString(name)},${description === null ? '$' : stepString(description)},${valueLiteral(value)},$);`
      );
    }
    const psetId = ++next;
    const seed = `${e.receiptSha256}:${e.globalId}`;
    lines.push(
      `#${psetId}=IFCPROPERTYSET(${stepString(ifcGuidFromSeed(`${seed}:pset`))},${owner},${stepString(PASSPORT_PSET)},${stepString('CarbonArchitect AI carbon passport')},(${propIds.map((p) => `#${p}`).join(',')}));`
    );
    lines.push(
      `#${++next}=IFCRELDEFINESBYPROPERTIES(${stepString(ifcGuidFromSeed(`${seed}:rel`))},${owner},$,$,(#${elementId}),#${psetId});`
    );
    written++;
  }
  if (!lines.length) return { data: ifc, written, missing };

  const at = dataEnd(text);
  const before = text.slice(0, at);
  const sep = before.endsWith('\n') ? '' : eol;
  const out = before + sep + lines.join(eol) + eol + text.slice(at);
  return { data: new Uint8Array(Buffer.from(out, 'latin1')), written, missing };
}

export type PassportValues = Record<string, number | string>;

/** Reads `Pset_CarbonArchitect` back per element GlobalId (used by the tests and for checks). */
export async function readCarbonPassport(ifc: Uint8Array): Promise<Map<string, PassportValues>> {
  const api = await getApi();
  const modelID = api.OpenModel(ifc);
  try {
    const out = new Map<string, PassportValues>();
    const rels = api.GetLineIDsWithType(modelID, WebIFC.IFCRELDEFINESBYPROPERTIES);
    for (let i = 0; i < rels.size(); i++) {
      const rel = api.GetLine(modelID, rels.get(i), false);
      const pset = api.GetLine(modelID, val(rel.RelatingPropertyDefinition) as number, false);
      if (pset.type !== WebIFC.IFCPROPERTYSET || decodeIfcString(val(pset.Name) as string) !== PASSPORT_PSET) continue;
      const values: PassportValues = {};
      for (const ref of pset.HasProperties ?? []) {
        const p = api.GetLine(modelID, val(ref) as number, false);
        const name = decodeIfcString(val(p.Name) as string);
        const v = val(p.NominalValue);
        if (name) values[name] = typeof v === 'string' ? decodeIfcString(v)! : (v as number);
      }
      for (const obj of rel.RelatedObjects ?? []) {
        const g = val(api.GetLine(modelID, val(obj) as number, false).GlobalId);
        if (typeof g === 'string') out.set(g, values);
      }
    }
    return out;
  } finally {
    api.CloseModel(modelID);
  }
}
