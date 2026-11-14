import type { EnergyInput } from '@/lib/calc/wholelife';
import type { MaterialClass, BuildUp } from './thermal';
import type { ProjectInputs, VariantInputs } from './inputs';

/** Result of one deterministic check (EU Taxonomy wording). */
export type CheckStatus = 'passed' | 'failed' | 'missing' | 'not_applicable' | 'not_assessed';
export const CHECK_LABELS: Record<CheckStatus, string> = {
  passed: 'Passed',
  failed: 'Failed',
  missing: 'Missing data',
  not_applicable: 'Not applicable',
  not_assessed: 'Not assessed',
};

/** How an indicator value was obtained. */
export type IndicatorStatus = 'calculated' | 'reported' | 'partial' | 'unavailable';
export const INDICATOR_LABELS: Record<IndicatorStatus, string> = {
  calculated: 'Calculated',
  reported: 'Reported (imported)',
  partial: 'Partially assessed',
  unavailable: 'Unavailable',
};

/** One material of a scenario, aggregated over its included lines. */
export type ScenarioMaterial = {
  materialText: string;
  cls: MaterialClass;
  /** null when a line has no mass (no density or unit that converts to kg) */
  massKg: number | null;
  a1a3Kg: number;
  /** EPD declares module D (benefits beyond the system: reuse, recycling, recovery potential) */
  declaresD: boolean;
  /** EPD declares at least one end-of-life module C1–C4 */
  declaresC: boolean;
  epdName: string | null;
  serviceLifeYears: number | null;
  serviceLifeSource: string;
  lines: number;
};

/** Everything the sustainability page needs about one variant (serialisable, sent to the browser). */
export type Scenario = {
  id: number;
  name: string;
  /** kg CO₂e; construction = A4–A5, use = B1–B7, eol = C1–C4 as declared by the EPDs (D never added) */
  totals: { a1a3: number; construction: number; use: number; eol: number; aToC: number; d: number; perM2A1A3: number | null; perM2AToC: number | null };
  /** Stage groups declared by at least one included line */
  declared: { product: boolean; construction: boolean; use: boolean; eol: boolean; d: boolean };
  coveragePct: number;
  linesTotal: number;
  linesIncluded: number;
  materials: ScenarioMaterial[];
  buildUps: BuildUp[];
  /** Annual delivered energy entered on the whole-life page (B6) */
  energy: EnergyInput[];
  inputs: VariantInputs;
};

export type ProjectContext = { id: number; name: string; gfaM2: number | null; buildingType: string | null; inputs: ProjectInputs };
