/**
 * Material circularity and design for disassembly (#61), Level(s) macro-objective 2.
 * Only what is documented or entered is reported: no material is called recyclable, reusable or
 * recycled unless the user said so, and each value carries whether it is documented or assumed.
 * Recycled (content), recyclable and reusable (end of life) are kept apart.
 */
import { num, type Connection, type MaterialCirc } from './inputs';
import type { Scenario, ScenarioMaterial } from './types';

export const DISASSEMBLY_SOURCE = 'ISO 20887:2020 design for disassembly and adaptability: reversible connections principle';
export const CONNECTION_LABELS: Record<Connection, string> = {
  dry: 'Dry / loose laid (clicked, stacked)',
  mechanical: 'Mechanical (screwed, bolted, nailed)',
  chemical: 'Chemical (glued, bonded, foamed)',
  cast: 'Cast in place / wet applied',
};
export const isReversible = (c: Connection | null | undefined): boolean | null => (c == null ? null : c === 'dry' || c === 'mechanical');

export type CircMaterialRow = ScenarioMaterial & {
  data: MaterialCirc;
  sharePct: number | null;
  reversible: boolean | null;
  /** Replacements within the study period from the RICS service life (null = lasts the whole period) */
  replacements: number | null;
};

export type ShareStat = { pct: number | null; coveragePct: number };
export type CircularityResult = {
  rows: CircMaterialRow[];
  massKg: number | null;
  massCoveragePct: number;
  recycledContent: ShareStat;
  reusable: ShareStat;
  recyclable: ShareStat;
  reversible: ShareStat;
  documentedPct: number;
  cdwRecoveryPct: number | null;
  cdwKgM2: number | null;
  replacements: number;
  epdModuleD: number;
};

/** Mass-weighted share of `pick` over materials where it is known; coverage = share of mass where known. */
function share(rows: CircMaterialRow[], pick: (r: CircMaterialRow) => number | null): ShareStat {
  const withMass = rows.filter((r) => r.massKg !== null && r.massKg > 0);
  const total = withMass.reduce((a, r) => a + r.massKg!, 0);
  const known = withMass.filter((r) => pick(r) !== null);
  const knownMass = known.reduce((a, r) => a + r.massKg!, 0);
  if (!total || !knownMass) return { pct: null, coveragePct: 0 };
  return { pct: known.reduce((a, r) => a + r.massKg! * pick(r)!, 0) / knownMass, coveragePct: (knownMass / total) * 100 };
}

const asPct = (b: boolean | null | undefined) => (b == null ? null : b ? 100 : 0);

export function assessCircularity(s: Scenario, studyPeriod = 50): CircularityResult {
  const total = s.materials.reduce((a, m) => a + (m.massKg ?? 0), 0);
  const rows: CircMaterialRow[] = s.materials.map((m) => {
    const data = s.inputs.materials[m.materialText] ?? {};
    return {
      ...m,
      data,
      sharePct: m.massKg !== null && total > 0 ? (m.massKg / total) * 100 : null,
      reversible: isReversible(data.connection),
      replacements: m.serviceLifeYears ? Math.max(0, Math.ceil(studyPeriod / m.serviceLifeYears) - 1) : null,
    };
  });
  const massKnown = s.materials.filter((m) => m.massKg !== null).length;
  const documented = rows.filter((r) => r.data.origin === 'documented').length;
  return {
    rows,
    massKg: total > 0 ? total : null,
    massCoveragePct: s.materials.length ? (massKnown / s.materials.length) * 100 : 0,
    recycledContent: share(rows, (r) => r.data.recycledPct ?? null),
    reusable: share(rows, (r) => asPct(r.data.reusable)),
    recyclable: share(rows, (r) => asPct(r.data.recyclable)),
    reversible: share(rows, (r) => asPct(r.reversible)),
    documentedPct: rows.length ? (documented / rows.length) * 100 : 0,
    cdwRecoveryPct: num(s.inputs.values, 'tax.cdw_recovery'),
    cdwKgM2: num(s.inputs.values, 'levels.cdw'),
    replacements: rows.reduce((a, r) => a + (r.replacements ?? 0), 0),
    epdModuleD: rows.filter((r) => r.declaresD).length,
  };
}
