/**
 * Occupant comfort and indoor environmental quality (#60): Level(s) macro-objective 4 and the
 * Beautiful value of the New European Bauhaus. Technical values come only from simulations or
 * measurements the user enters; nothing is estimated. Occupant feedback is kept separate.
 */
import { num, str } from './inputs';
import type { Scenario } from './types';

export type Tone = 'green' | 'amber' | 'red' | 'gray';
export type ComfortIndicator = {
  key: string;
  label: string;
  unit: string;
  value: number | null;
  better: 'lower' | 'higher';
  /** Category or verdict when a standard gives one; null = shown, not judged */
  judgement: string | null;
  tone: Tone;
  standard: string;
  source: string | null;
};

/** EN 16798-1:2019, Annex B: default design CO₂ concentrations above outdoor for categories I–III. */
export const CO2_CATEGORIES = [
  { max: 550, label: 'Category I' },
  { max: 800, label: 'Category II' },
  { max: 1350, label: 'Category III' },
] as const;

export function co2Category(ppmAboveOutdoor: number): { label: string; tone: Tone } {
  const c = CO2_CATEGORIES.find((x) => ppmAboveOutdoor <= x.max);
  if (!c) return { label: 'Category IV (below III)', tone: 'red' };
  return { label: c.label, tone: c.label === 'Category III' ? 'amber' : 'green' };
}

export const ORIGIN_LABELS: Record<string, string> = { design: 'Design target', simulation: 'Simulation', measured: 'Measured' };

export function comfortIndicators(s: Scenario): ComfortIndicator[] {
  const v = s.inputs.values;
  const src = (k: string) => s.inputs.sources[k] ?? null;
  const co2 = num(v, 'comfort.co2');
  const daylight = num(v, 'comfort.daylight');
  const target = num(v, 'comfort.daylight_target');
  const cat = co2 === null ? null : co2Category(co2);
  return [
    { key: 'comfort.overheat', label: 'Time outside thermal comfort range', unit: '% of hours', value: num(v, 'comfort.overheat'), better: 'lower', judgement: null, tone: 'gray', standard: 'Level(s) 4.2, EN 16798-1', source: src('comfort.overheat') },
    { key: 'comfort.top_max', label: 'Maximum operative temperature', unit: '°C', value: num(v, 'comfort.top_max'), better: 'lower', judgement: null, tone: 'gray', standard: 'EN 16798-1', source: src('comfort.top_max') },
    { key: 'comfort.co2', label: 'CO₂ above outdoor (P95)', unit: 'ppm', value: co2, better: 'lower', judgement: cat?.label ?? null, tone: cat?.tone ?? 'gray', standard: 'Level(s) 4.1, EN 16798-1 Annex B', source: src('comfort.co2') },
    { key: 'comfort.ventilation', label: 'Ventilation rate', unit: 'l/s·person', value: num(v, 'comfort.ventilation'), better: 'higher', judgement: null, tone: 'gray', standard: 'Level(s) 4.1, EN 16798-1', source: src('comfort.ventilation') },
    {
      key: 'comfort.daylight',
      label: 'Daylight factor (median)',
      unit: '%',
      value: daylight,
      better: 'higher',
      judgement: daylight === null || target === null ? null : daylight >= target ? `Meets target ${target}%` : `Below target ${target}%`,
      tone: daylight === null || target === null ? 'gray' : daylight >= target ? 'green' : 'amber',
      standard: 'Level(s) 4.3, EN 17037',
      source: src('comfort.daylight'),
    },
    { key: 'comfort.airborne', label: 'Airborne sound insulation', unit: 'dB', value: num(v, 'comfort.airborne'), better: 'higher', judgement: null, tone: 'gray', standard: 'Level(s) 4.4, national requirements', source: src('comfort.airborne') },
    { key: 'comfort.impact', label: 'Impact sound level', unit: 'dB', value: num(v, 'comfort.impact'), better: 'lower', judgement: null, tone: 'gray', standard: 'Level(s) 4.4, national requirements', source: src('comfort.impact') },
    { key: 'comfort.facade', label: 'Facade sound insulation', unit: 'dB', value: num(v, 'comfort.facade'), better: 'higher', judgement: null, tone: 'gray', standard: 'Level(s) 4.4', source: src('comfort.facade') },
  ];
}

export const FEEDBACK_ITEMS = [
  ['thermal', 'Thermal comfort'],
  ['air', 'Air quality'],
  ['light', 'Light and view'],
  ['acoustic', 'Acoustics'],
  ['overall', 'Overall satisfaction'],
] as const;

export function comfortOrigin(s: Scenario): string | null {
  const o = str(s.inputs.values, 'comfort.origin');
  return o ? (ORIGIN_LABELS[o] ?? o) : null;
}

/** Materials with a documented low-emission label (VOC), out of all materials of the scenario. */
export function emissionLabels(s: Scenario): { labelled: number; total: number } {
  return { labelled: s.materials.filter((m) => s.inputs.materials[m.materialText]?.emissionLabel).length, total: s.materials.length };
}
