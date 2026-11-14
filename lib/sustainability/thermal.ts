/**
 * Building energy efficiency (#59): U-values of multilayer assemblies after ISO 6946 (simplified,
 * homogeneous layers only) and the envelope transmission coefficient ΣU·A. Pure and DB-free.
 *
 *   U = 1 / (Rsi + Σ dᵢ/λᵢ + Rse)        Rsi / Rse: ISO 6946:2017, Table 7
 *
 * Energy demand is never derived from these numbers or from EPD data: heating and cooling demand
 * come from an imported simulation (ISO 52016-1 or the national method).
 */
import type { AssemblyInput, HeatFlow } from './inputs';

export const SURFACE_RESISTANCE: Record<HeatFlow, { rsi: number; rse: number }> = {
  horizontal: { rsi: 0.13, rse: 0.04 },
  up: { rsi: 0.1, rse: 0.04 },
  down: { rsi: 0.17, rse: 0.04 },
};
export const SURFACE_SOURCE = 'ISO 6946:2017, Table 7 (conventional surface resistances)';

// ---------------------------------------------------------------------------
// Material classes and reference conductivities
// ---------------------------------------------------------------------------

export type MaterialClass =
  | 'reinforced_concrete' | 'concrete' | 'steel' | 'aluminium' | 'timber' | 'gypsum_board' | 'gypsum_fibre'
  | 'insulation' | 'masonry' | 'screed' | 'render' | 'bitumen' | 'gravel' | 'glass' | 'air' | 'other';

const CLASS_RULES: [MaterialClass, RegExp][] = [
  ['air', /\b(zrak|air ?(gap|layer|space)|luftschicht)\b/i],
  ['insulation', /izolac|insulat|dämm|eps|xps|mineral ?wool|kamena volna|steklena volna|steinwolle|glaswolle|pir|pur|celulo/i],
  ['reinforced_concrete', /armiran|reinforced concrete|stahlbeton/i],
  ['steel', /jeklo|steel|stahl|armatur|rebar/i],
  ['aluminium', /alumin/i],
  ['screed', /estrih|screed/i],
  ['concrete', /beton|concrete/i],
  ['gypsum_fibre', /mavčno-vlakn|gipsfaser|gypsum fib|fermacell/i],
  ['gypsum_board', /mavčn|gips|plasterboard|gypsum|drywall/i],
  ['timber', /\bles\b|lesen|clt|križno lepljen|timber|wood|holz|glulam|lepljen les|ploskovni les|osb|vezan/i],
  ['masonry', /opek|brick|ziegel|block|blok|porobeton|siporex|aerated|masonry|mauerwerk/i],
  ['render', /omet|render|plaster|putz/i],
  ['bitumen', /bitum|hidroizol|membran/i],
  ['gravel', /prod|gravel|kies|pesek|sand/i],
  ['glass', /steklo|glass|glas/i],
];

export function materialClass(material: string): MaterialClass {
  for (const [cls, re] of CLASS_RULES) if (re.test(material)) return cls;
  return 'other';
}

const ISO_10456 = 'ISO 10456:2007, Table 3 (design thermal values)';

/**
 * Generic design conductivity for a material class, only where ISO 10456 lists a value and the
 * density (when needed) is known. Insulation, masonry, screed and render vary too much by product:
 * they return null and the manufacturer's declared λ must be entered.
 */
export function referenceLambda(material: string, densityKgM3: number | null): { lambda: number; source: string } | null {
  const cls = materialClass(material);
  const d = densityKgM3;
  switch (cls) {
    case 'reinforced_concrete':
      return { lambda: 2.3, source: `${ISO_10456}: reinforced concrete with 1% steel` };
    case 'concrete':
      if (d === null) return null;
      if (d < 1900) return { lambda: 1.15, source: `${ISO_10456}: concrete, medium density 1800 kg/m³` };
      if (d < 2100) return { lambda: 1.35, source: `${ISO_10456}: concrete, medium density 2000 kg/m³` };
      if (d < 2300) return { lambda: 1.65, source: `${ISO_10456}: concrete, medium density 2200 kg/m³` };
      return { lambda: 2.0, source: `${ISO_10456}: concrete, high density 2400 kg/m³` };
    case 'steel':
      return { lambda: 50, source: `${ISO_10456}: steel` };
    case 'aluminium':
      return { lambda: 160, source: `${ISO_10456}: aluminium alloys` };
    case 'timber':
      if (d === null) return null;
      if (d <= 475) return { lambda: 0.12, source: `${ISO_10456}: timber 450 kg/m³` };
      if (d <= 600) return { lambda: 0.13, source: `${ISO_10456}: timber 500 kg/m³` };
      if (d <= 850) return { lambda: 0.18, source: `${ISO_10456}: timber 700 kg/m³` };
      return null;
    case 'gypsum_board':
      if (d !== null && d > 950) return null;
      return d !== null && d <= 800
        ? { lambda: 0.21, source: `${ISO_10456}: gypsum plasterboard 700 kg/m³` }
        : { lambda: 0.25, source: `${ISO_10456}: gypsum plasterboard 900 kg/m³${d === null ? ' (density not stated, 900 kg/m³ assumed)' : ''}` };
    case 'bitumen':
      return { lambda: 0.23, source: `${ISO_10456}: bitumen felt/sheet 1100 kg/m³` };
    case 'gravel':
      return { lambda: 2.0, source: `${ISO_10456}: sand and gravel` };
    case 'glass':
      return { lambda: 1.0, source: `${ISO_10456}: soda lime glass` };
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Build-ups and roles
// ---------------------------------------------------------------------------

export type BuildUpLayer = { material: string; thicknessM: number; ifcLambda: number | null; densityKgM3: number | null };
export type ElementRole = 'external_wall' | 'roof' | 'ground_floor' | 'internal' | 'other';
export const ROLE_LABELS: Record<ElementRole, string> = {
  external_wall: 'External walls',
  roof: 'Roof',
  ground_floor: 'Ground floor',
  internal: 'Internal elements',
  other: 'Other elements',
};

/** A build-up found in the model: identical layer sequences are merged (count and area added up). */
export type BuildUp = {
  key: string;
  name: string;
  ifcType: string;
  role: ElementRole;
  layers: BuildUpLayer[];
  /** U-value stated in the IFC property set (W/m²K), when every element of the group states the same one */
  ifcU: number | null;
  areaM2: number | null;
  count: number;
  source: 'ifc' | 'boq';
};

export function elementRole(ifcType: string, text: string): ElementRole {
  const t = text.toLowerCase();
  if (/notranj|internal|interior|innen|medetaž|intermediate|zwischen|predeln|partition/.test(t)) return 'internal';
  const type = ifcType.toLowerCase();
  if (type === 'ifcroof' || /streh|strešn|roof|dach/.test(t)) return 'roof';
  // Walls that are not marked internal are treated as envelope walls.
  if (type.startsWith('ifcwall')) return 'external_wall';
  if (type === 'ifcslab' && /taln|ground|bodenplatte|temeljn|foundation|floor on/.test(t)) return 'ground_floor';
  return 'other';
}

export const flowForRole = (role: ElementRole): HeatFlow => (role === 'roof' ? 'up' : role === 'ground_floor' ? 'down' : 'horizontal');

export const buildUpSignature = (layers: { material: string; thicknessM: number }[]) =>
  layers.map((l) => `${l.material.trim().toLowerCase()}@${Math.round(l.thicknessM * 1000)}`).join('|');

/** Merges per-element build-ups with the same layer sequence and role. */
export function mergeBuildUps(items: Omit<BuildUp, 'key' | 'count'>[]): BuildUp[] {
  const map = new Map<string, BuildUp>();
  for (const it of items) {
    const k = `${it.role}|${buildUpSignature(it.layers)}`;
    const cur = map.get(k);
    if (!cur) {
      map.set(k, { ...it, key: k, count: 1 });
      continue;
    }
    cur.count += 1;
    cur.areaM2 = cur.areaM2 !== null && it.areaM2 !== null ? cur.areaM2 + it.areaM2 : (cur.areaM2 ?? it.areaM2);
    if (cur.ifcU !== it.ifcU) cur.ifcU = null;
  }
  return [...map.values()].sort((a, b) => (b.areaM2 ?? 0) - (a.areaM2 ?? 0) || a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// U-value
// ---------------------------------------------------------------------------

export type LambdaOrigin = 'user' | 'ifc' | 'reference' | 'missing';
export type ULayer = { material: string; thicknessM: number; lambda: number | null; origin: LambdaOrigin; source: string; r: number | null };
export type UResult = {
  u: number | null;
  rTotal: number | null;
  rsi: number;
  rse: number;
  layers: ULayer[];
  missing: string[];
  /** Limits of the simplified calculation that apply to this assembly */
  limitations: string[];
};

export type LambdaOverrides = Record<string, { lambda: number; source: string }>;

/** λ for one layer: user override, then IFC material property, then ISO 10456 reference, else missing. */
export function resolveLambda(layer: { material: string; ifcLambda?: number | null; densityKgM3?: number | null; lambda?: number | null; source?: string | null }, overrides: LambdaOverrides = {}): { lambda: number | null; origin: LambdaOrigin; source: string } {
  if (layer.lambda != null) return { lambda: layer.lambda, origin: 'user', source: layer.source || 'Entered by the user' };
  const o = overrides[layer.material];
  if (o) return { lambda: o.lambda, origin: 'user', source: o.source || 'Entered by the user' };
  if (layer.ifcLambda != null) return { lambda: layer.ifcLambda, origin: 'ifc', source: 'IFC material property (Pset_MaterialThermal.ThermalConductivity)' };
  const ref = referenceLambda(layer.material, layer.densityKgM3 ?? null);
  if (ref) return { ...ref, origin: 'reference' };
  return { lambda: null, origin: 'missing', source: 'Not known: enter the declared λ from the product data sheet or EPD' };
}

const INHOMOGENEOUS = /stud|okvir|frame|ständer|letv|batten|rib|rebr|lattung|konstrukcij/i;

export function uValue(
  layers: { material: string; thicknessM: number; ifcLambda?: number | null; densityKgM3?: number | null; lambda?: number | null; source?: string | null }[],
  flow: HeatFlow,
  overrides: LambdaOverrides = {},
  role?: ElementRole,
): UResult {
  const { rsi, rse } = SURFACE_RESISTANCE[flow];
  const out: ULayer[] = layers.map((l) => {
    const r = resolveLambda(l, overrides);
    return { material: l.material, thicknessM: l.thicknessM, lambda: r.lambda, origin: r.origin, source: r.source, r: r.lambda ? l.thicknessM / r.lambda : null };
  });
  const missing = out.filter((l) => l.lambda === null).map((l) => l.material);
  const limitations = ['Thermal bridges (ψ, χ) are not included; the real heat loss of the envelope is higher.'];
  if (layers.some((l) => materialClass(l.material) === 'air')) limitations.push('Air layers need a thermal resistance from ISO 6946 Table 8; enter it as an equivalent λ.');
  if (layers.some((l) => INHOMOGENEOUS.test(l.material))) limitations.push('Inhomogeneous layer (studs, battens, frame): ISO 6946 requires the upper/lower limit method; this simple sum overestimates the performance.');
  if (layers.some((l) => ['steel', 'aluminium'].includes(materialClass(l.material)))) limitations.push('Metal layer in the build-up: likely a thermal bridge; check fixings (ΔUf) and penetrations.');
  if (role === 'ground_floor') limitations.push('Ground-contact element: the heat loss through the ground needs ISO 13370; the value covers the construction only.');
  const rLayers = out.reduce((a, l) => a + (l.r ?? 0), 0);
  const rTotal = missing.length ? null : rsi + rLayers + rse;
  return { u: rTotal ? 1 / rTotal : null, rTotal, rsi, rse, layers: out, missing, limitations };
}

export function assemblyU(a: AssemblyInput, overrides: LambdaOverrides = {}): UResult {
  return uValue(a.layers.map((l) => ({ material: l.material, thicknessM: l.thicknessM, lambda: l.lambda, source: l.source ?? null })), a.flow, overrides);
}

export type UComparison = { before: number | null; after: number | null; diff: number | null; diffPct: number | null; verdict: 'better' | 'worse' | 'same' | 'unknown'; text: string };

/** Before/after a material replacement. Lower U = less transmission heat loss. */
export function compareU(before: number | null, after: number | null): UComparison {
  if (before === null || after === null) return { before, after, diff: null, diffPct: null, verdict: 'unknown', text: 'Cannot compare: a conductivity is missing in one of the build-ups.' };
  const diff = after - before;
  const diffPct = before > 0 ? (diff / before) * 100 : null;
  const same = Math.abs(diff) < 0.005;
  const verdict = same ? 'same' : diff < 0 ? 'better' : 'worse';
  const text = same
    ? 'Practically the same thermal performance.'
    : verdict === 'better'
      ? `Improves thermal performance: U falls by ${Math.abs(diff).toFixed(2)} W/m²K (${Math.abs(diffPct ?? 0).toFixed(0)}%). Transmission heat loss through this element falls in the same proportion; heating demand falls less, as ventilation, solar and internal gains do not change.`
      : `Reduces thermal performance: U rises by ${diff.toFixed(2)} W/m²K (${(diffPct ?? 0).toFixed(0)}%). Expect more heating demand in winter; in summer the effect on cooling depends on shading, ventilation and thermal mass.`;
  return { before, after, diff, diffPct, verdict, text };
}

export type RoleSummary = { role: ElementRole; u: number | null; areaM2: number | null; ua: number | null; buildUps: number; missing: number };

/** Area-weighted U per envelope role and ΣU·A (W/K, without thermal bridges). */
export function envelopeSummary(buildUps: BuildUp[], overrides: LambdaOverrides = {}): { roles: RoleSummary[]; ua: number | null; uaComplete: boolean } {
  const roles: RoleSummary[] = [];
  let ua = 0;
  let complete = true;
  let any = false;
  for (const role of ['external_wall', 'roof', 'ground_floor'] as ElementRole[]) {
    const items = buildUps.filter((b) => b.role === role);
    if (!items.length) continue;
    let a = 0;
    let uaRole = 0;
    let missing = 0;
    for (const b of items) {
      const u = b.ifcU ?? uValue(b.layers, flowForRole(role), overrides, role).u;
      if (u === null || b.areaM2 === null) {
        missing += 1;
        continue;
      }
      a += b.areaM2;
      uaRole += u * b.areaM2;
    }
    if (missing) complete = false;
    if (a > 0) any = true;
    ua += uaRole;
    roles.push({ role, u: a > 0 ? uaRole / a : null, areaM2: a > 0 ? a : null, ua: a > 0 ? uaRole : null, buildUps: items.length, missing });
  }
  return { roles, ua: any ? ua : null, uaComplete: complete && any };
}
