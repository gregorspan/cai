'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { assessScenario } from '@/lib/sustainability/assess';
import type { ProjectInputs, VariantInputs } from '@/lib/sustainability/inputs';
import type { ProjectContext, Scenario } from '@/lib/sustainability/types';
import { cn } from '@/lib/utils';
import { type TabProps } from './shared';
import { TABS, type TabKey } from './tabs';
import { OverviewTab } from './overview-tab';
import { TaxonomyTab } from './taxonomy-tab';
import { LevelsTab } from './levels-tab';
import { NebTab } from './neb-tab';
import { EnergyTab } from './energy-tab';
import { ComfortTab } from './comfort-tab';
import { CircularityTab } from './circularity-tab';
import { RoadmapTab } from './roadmap-tab';

const VIEWS: Record<TabKey, (p: TabProps) => React.ReactNode> = {
  overview: OverviewTab,
  taxonomy: TaxonomyTab,
  levels: LevelsTab,
  neb: NebTab,
  energy: EnergyTab,
  comfort: ComfortTab,
  circularity: CircularityTab,
  roadmap: RoadmapTab,
};

export function SustainabilityClient({ project, scenarios, initialTab, year, allStages }: { project: ProjectContext; scenarios: Scenario[]; initialTab: TabKey; year: number; allStages: boolean }) {
  const [tab, setTab] = useState<TabKey>(initialTab);
  const [pInputs, setPInputs] = useState<ProjectInputs>(project.inputs);
  const [vInputs, setVInputs] = useState<Record<number, VariantInputs>>(() => Object.fromEntries(scenarios.map((s) => [s.id, s.inputs])));
  const [dirty, setDirty] = useState<{ project: boolean; variants: number[] }>({ project: false, variants: [] });
  const [editId, setEditId] = useState(scenarios[0].id);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Every number on the page comes from lib/sustainability and recalculates on each change.
  const live = useMemo(() => {
    const ctx = { ...project, inputs: pInputs };
    const ss = scenarios.map((s) => ({ ...s, inputs: vInputs[s.id] }));
    return { ctx, ss, assessments: ss.map((s) => assessScenario(ctx, s, year)) };
  }, [project, scenarios, pInputs, vInputs, year]);

  const props: TabProps = {
    project: live.ctx,
    scenarios: live.ss,
    assessments: live.assessments,
    edit: live.assessments.find((a) => a.scenario.id === editId) ?? live.assessments[0],
    setEditId,
    setVariant: (id, fn) => {
      setVInputs((cur) => ({ ...cur, [id]: fn(cur[id]) }));
      setDirty((d) => (d.variants.includes(id) ? d : { ...d, variants: [...d.variants, id] }));
    },
    setProject: (fn) => {
      setPInputs(fn);
      setDirty((d) => ({ ...d, project: true }));
    },
    year,
    allStages,
  };

  const select = (t: TabKey) => {
    setTab(t);
    window.history.replaceState(null, '', t === 'overview' ? window.location.pathname : `?tab=${t}`);
  };

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const put = async (url: string, body: unknown) => {
        const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Save failed (${res.status})`);
      };
      if (dirty.project) await put(`/api/projects/${project.id}/sustainability`, pInputs);
      for (const id of dirty.variants) await put(`/api/variants/${id}/sustainability`, vInputs[id]);
      setDirty({ project: false, variants: [] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const unsaved = dirty.project || dirty.variants.length > 0;
  const View = VIEWS[tab];
  return (
    <div className="space-y-6">
      <nav className="-mt-2 flex gap-1 overflow-x-auto border-b" aria-label="Sustainability topic">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => select(t.key)}
            aria-current={tab === t.key ? 'page' : undefined}
            className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm', tab === t.key ? 'border-gray-900 font-medium text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-800')}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <View {...props} />
      {(unsaved || error) && (
        <div className="sticky bottom-4 z-30 mx-auto flex w-fit items-center gap-3 rounded-full border bg-white px-4 py-2 text-sm shadow-lg">
          <span className={error ? 'text-red-700' : 'text-gray-700'}>{error ?? 'Unsaved changes'}</span>
          <Button size="sm" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        </div>
      )}
    </div>
  );
}
