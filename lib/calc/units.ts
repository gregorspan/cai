/**
 * Unit normalisation and conversion. Pure, deterministic, unit-tested.
 * quantity_in_declared_unit = quantity × factor
 */

export const CANONICAL_UNITS = ['m3', 'm2', 'm', 'kg', 't', 'pcs'] as const;
export type CanonicalUnit = (typeof CANONICAL_UNITS)[number];

const UNIT_ALIASES: Record<string, CanonicalUnit> = {
  m3: 'm3', 'm³': 'm3', 'm^3': 'm3', cbm: 'm3', 'cu m': 'm3', 'kubični meter': 'm3',
  m2: 'm2', 'm²': 'm2', 'm^2': 'm2', sqm: 'm2', 'sq m': 'm2',
  m: 'm', 'm1': 'm', lm: 'm', 'tm': 'm', meter: 'm', metre: 'm',
  kg: 'kg', kilogram: 'kg', kilogramm: 'kg',
  t: 't', to: 't', tonne: 't', tonnes: 't', ton: 't', tona: 't', tone: 't',
  pcs: 'pcs', pc: 'pcs', kom: 'pcs', kos: 'pcs', 'kom.': 'pcs', 'kos.': 'pcs',
  stk: 'pcs', 'stück': 'pcs', piece: 'pcs', pieces: 'pcs', unit: 'pcs', item: 'pcs', each: 'pcs',
};

/** Returns the canonical unit, or null if the text is not a recognised unit. */
export function normalizeUnit(raw: string | null | undefined): CanonicalUnit | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^1\s*/, '') // "1 m3" in declared units
    .replace(/\.$/, '');
  if (s in UNIT_ALIASES) return UNIT_ALIASES[s];
  const compact = s.replace(/\s/g, '');
  if (compact in UNIT_ALIASES) return UNIT_ALIASES[compact];
  return null;
}

export type ConversionInput = {
  from: CanonicalUnit;
  to: string; // declared unit of the EPD (may be non-canonical, e.g. "m2 at 100 mm")
  densityKgM3?: number | null;
  densitySource?: string; // shown in the note
  thicknessM?: number | null;
};

export type Conversion =
  | { ok: true; factor: number; note: string }
  | { ok: false; factor: null; note: string; missing: ('density' | 'thickness' | 'unit')[] };

const fmt = (n: number) => String(Number(n.toPrecision(10)));

export function convert(input: ConversionInput): Conversion {
  const to = normalizeUnit(input.to);
  const { from } = input;
  const density = input.densityKgM3 ?? null;
  const thickness = input.thicknessM ?? null;
  const dSrc = input.densitySource ? ` (${input.densitySource})` : '';

  if (!to) {
    return {
      ok: false,
      factor: null,
      note: `EPD declared unit "${input.to}" is not a supported unit`,
      missing: ['unit'],
    };
  }
  if (from === to) return { ok: true, factor: 1, note: `same unit (${from})` };

  const needDensity = () => !(density !== null && density > 0);
  const needThickness = () => !(thickness !== null && thickness > 0);
  const fail = (missing: ('density' | 'thickness')[]): Conversion => ({
    ok: false,
    factor: null,
    note: `${from} → ${to} needs ${missing.join(' and ')}, which ${
      missing.length > 1 ? 'are' : 'is'
    } missing`,
    missing,
  });

  // mass ↔ mass
  if (from === 'kg' && to === 't') return { ok: true, factor: 1 / 1000, note: 'kg → t: ÷ 1000' };
  if (from === 't' && to === 'kg') return { ok: true, factor: 1000, note: 't → kg: × 1000' };

  // volume → mass
  if (from === 'm3' && (to === 'kg' || to === 't')) {
    if (needDensity()) return fail(['density']);
    const f = to === 'kg' ? density! : density! / 1000;
    return {
      ok: true,
      factor: f,
      note: `m3 → ${to}: × density ${fmt(density!)} kg/m3${dSrc}${to === 't' ? ' ÷ 1000' : ''}`,
    };
  }

  // area → volume / mass
  if (from === 'm2' && to === 'm3') {
    if (needThickness()) return fail(['thickness']);
    return { ok: true, factor: thickness!, note: `m2 → m3: × thickness ${fmt(thickness!)} m` };
  }
  if (from === 'm2' && (to === 'kg' || to === 't')) {
    const missing: ('density' | 'thickness')[] = [];
    if (needThickness()) missing.push('thickness');
    if (needDensity()) missing.push('density');
    if (missing.length) return fail(missing);
    const f = thickness! * density! * (to === 't' ? 1 / 1000 : 1);
    return {
      ok: true,
      factor: f,
      note: `m2 → ${to}: × thickness ${fmt(thickness!)} m × density ${fmt(density!)} kg/m3${dSrc}${
        to === 't' ? ' ÷ 1000' : ''
      }`,
    };
  }

  return {
    ok: false,
    factor: null,
    note: `no conversion from ${from} to ${to}`,
    missing: ['unit'],
  };
}
