'use client';

import { Badge } from '@/components/carbon/ui';
import type { FieldDef } from '@/lib/sustainability/fields';
import type { Val } from '@/lib/sustainability/inputs';
import { CHECK_LABELS, INDICATOR_LABELS, type CheckStatus, type IndicatorStatus } from '@/lib/sustainability/types';
import { cn } from '@/lib/utils';

export { TABS, type TabKey } from './tabs';

const CHECK_TONE: Record<CheckStatus, 'green' | 'red' | 'amber' | 'gray' | 'blue'> = { passed: 'green', failed: 'red', missing: 'amber', not_applicable: 'gray', not_assessed: 'blue' };
export const CheckBadge = ({ status }: { status: CheckStatus }) => <Badge tone={CHECK_TONE[status]}>{CHECK_LABELS[status]}</Badge>;

const IND_TONE: Record<IndicatorStatus, 'green' | 'blue' | 'amber' | 'gray'> = { calculated: 'green', reported: 'blue', partial: 'amber', unavailable: 'gray' };
export const IndicatorBadge = ({ status }: { status: IndicatorStatus }) => <Badge tone={IND_TONE[status]}>{INDICATOR_LABELS[status]}</Badge>;

export const fmt = (n: number | null | undefined, d = 1) => (n === null || n === undefined || !Number.isFinite(n) ? '–' : n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }));

export const Missing = () => <span className="text-xs italic text-gray-400">missing</span>;

export const inputCls = 'h-8 w-full rounded-md border bg-white px-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200';

/** Segmented control to pick the scenario whose data is edited. */
export function ScenarioPicker({ scenarios, value, onChange, label = 'Data for' }: { scenarios: { id: number; name: string }[]; value: number; onChange: (id: number) => void; label?: string }) {
  if (scenarios.length < 2) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-xs font-medium text-gray-500">{label}</span>
      <div role="tablist" className="inline-flex flex-wrap rounded-lg border bg-gray-50 p-0.5">
        {scenarios.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={s.id === value} onClick={() => onChange(s.id)} className={cn('rounded-md px-3 py-1', s.id === value ? 'bg-white font-medium text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-900')}>
            {s.name}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Renders any list of FieldDefs. Empty input = not entered (null), never zero. */
export function FieldForm({
  fields,
  values,
  sources,
  onValue,
  onSource,
}: {
  fields: FieldDef[];
  values: Record<string, Val>;
  sources?: Record<string, string>;
  onValue: (key: string, v: Val) => void;
  onSource?: (key: string, s: string) => void;
}) {
  return (
    <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      {fields.map((f) => {
        const v = values[f.key] ?? null;
        return (
          <div key={f.key} className={cn(f.kind === 'yesno' && 'sm:col-span-2')}>
            <label className="block text-sm text-gray-800" htmlFor={f.key}>
              {f.label} {f.unit && <span className="text-xs text-gray-500">({f.unit})</span>}
            </label>
            <div className="mt-1 flex gap-2">
              {f.kind === 'number' && (
                <input
                  id={f.key}
                  type="number"
                  inputMode="decimal"
                  min={f.min}
                  max={f.max}
                  step="any"
                  value={typeof v === 'number' ? v : ''}
                  onChange={(e) => onValue(f.key, e.target.value === '' ? null : Number(e.target.value))}
                  className={cn(inputCls, 'max-w-40')}
                />
              )}
              {f.kind === 'text' && <input id={f.key} value={typeof v === 'string' ? v : ''} onChange={(e) => onValue(f.key, e.target.value || null)} className={inputCls} />}
              {f.kind === 'yesno' && (
                <select id={f.key} value={v === true ? 'yes' : v === false ? 'no' : ''} onChange={(e) => onValue(f.key, e.target.value === '' ? null : e.target.value === 'yes')} className={cn(inputCls, 'max-w-40')}>
                  <option value="">Not answered</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              )}
              {f.kind === 'choice' && (
                <select id={f.key} value={typeof v === 'string' ? v : ''} onChange={(e) => onValue(f.key, e.target.value || null)} className={cn(inputCls, 'max-w-sm')}>
                  <option value="">Not answered</option>
                  {f.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              )}
              {onSource && v !== null && f.kind !== 'text' && (
                <input aria-label={`Source of ${f.label}`} placeholder="Source / document" value={sources?.[f.key] ?? ''} onChange={(e) => onSource(f.key, e.target.value)} className={cn(inputCls, 'text-xs')} />
              )}
            </div>
            {f.help && <p className="mt-1 text-xs text-gray-500">{f.help}</p>}
          </div>
        );
      })}
    </div>
  );
}

/** Small section heading used inside tabs. */
export const H = ({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) => (
  <div>
    <h2 className="text-lg font-medium text-gray-900">{children}</h2>
    {sub && <p className="text-sm text-gray-600">{sub}</p>}
  </div>
);

export const Note = ({ children }: { children: React.ReactNode }) => <p className="text-xs text-gray-500">{children}</p>;

/** Comparison table: one row per item, one column per scenario. */
export function ScenarioTable<T>({
  scenarios,
  rows,
  head = 'Indicator',
  label,
  cell,
}: {
  scenarios: { id: number; name: string }[];
  rows: T[];
  head?: string;
  label: (r: T) => React.ReactNode;
  cell: (r: T, scenarioIndex: number) => React.ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-white">
      <table className="min-w-full divide-y text-sm">
        <thead className="bg-gray-50">
          <tr>
            <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500">{head}</th>
            {scenarios.map((s) => <th key={s.id} className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500">{s.name}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r, i) => (
            <tr key={i} className="align-top">
              <td className="px-3 py-2 text-gray-800">{label(r)}</td>
              {scenarios.map((s, j) => <td key={s.id} className="px-3 py-2">{cell(r, j)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export type TabProps = {
  project: import('@/lib/sustainability/types').ProjectContext;
  scenarios: import('@/lib/sustainability/types').Scenario[];
  assessments: import('@/lib/sustainability/assess').Assessment[];
  edit: import('@/lib/sustainability/assess').Assessment;
  setEditId: (id: number) => void;
  setVariant: (id: number, fn: (i: import('@/lib/sustainability/inputs').VariantInputs) => import('@/lib/sustainability/inputs').VariantInputs) => void;
  setProject: (fn: (p: import('@/lib/sustainability/inputs').ProjectInputs) => import('@/lib/sustainability/inputs').ProjectInputs) => void;
  year: number;
  allStages: boolean;
};

/** Helpers that set one value or source of the edited scenario / the project. */
export function editors(p: TabProps) {
  const id = p.edit.scenario.id;
  return {
    v: {
      values: p.edit.scenario.inputs.values,
      sources: p.edit.scenario.inputs.sources,
      onValue: (k: string, val: Val) => p.setVariant(id, (i) => ({ ...i, values: { ...i.values, [k]: val } })),
      onSource: (k: string, s: string) => p.setVariant(id, (i) => ({ ...i, sources: { ...i.sources, [k]: s } })),
    },
    p: {
      values: p.project.inputs.values,
      sources: p.project.inputs.sources,
      onValue: (k: string, val: Val) => p.setProject((i) => ({ ...i, values: { ...i.values, [k]: val } })),
      onSource: (k: string, s: string) => p.setProject((i) => ({ ...i, sources: { ...i.sources, [k]: s } })),
    },
  };
}
