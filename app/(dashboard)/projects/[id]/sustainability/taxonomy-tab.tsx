'use client';

import { Badge, Banner, Details } from '@/components/carbon/ui';
import { ENERGY_FIELDS, PROJECT_FIELDS, SITE_FIELDS, TAXONOMY_FIELDS } from '@/lib/sustainability/fields';
import { ALIGNMENT_LABELS, TAXONOMY_VERSION, TAX_GROUP_LABELS, type TaxGroup } from '@/lib/sustainability/taxonomy';
import { CheckBadge, FieldForm, H, Note, ScenarioPicker, editors, type TabProps } from './shared';

const GROUPS: TaxGroup[] = ['eligibility', 'sc', 'dnsh', 'ms'];

export function TaxonomyTab(p: TabProps) {
  const { assessments, edit, scenarios } = p;
  const e = editors(p);
  const tax = edit.taxonomy;
  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <H sub="Activity 7.1 Construction of new buildings: which selected criteria are met, which fail and which need data or documents.">EU Taxonomy pre-assessment</H>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {assessments.map((a) => (
            <div key={a.scenario.id} className="rounded-xl border bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-gray-900">{a.scenario.name}</span>
                <Badge tone={a.taxonomy.alignment === 'potentially_aligned' ? 'green' : a.taxonomy.alignment === 'not_aligned' ? 'red' : a.taxonomy.alignment === 'incomplete' ? 'amber' : 'gray'}>{ALIGNMENT_LABELS[a.taxonomy.alignment]}</Badge>
              </div>
              <p className="mt-2 text-sm text-gray-600">{a.taxonomy.summary}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <ScenarioPicker scenarios={scenarios} value={edit.scenario.id} onChange={p.setEditId} label="Details for" />
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500">Criterion · {edit.scenario.name}</th>
                {scenarios.map((s) => <th key={s.id} className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500">{s.name}</th>)}
              </tr>
            </thead>
            {GROUPS.map((g) => (
              <tbody key={g} className="divide-y border-t">
                <tr className="bg-gray-50/60"><td colSpan={scenarios.length + 1} className="px-3 py-1.5 text-xs font-medium text-gray-500">{TAX_GROUP_LABELS[g]}</td></tr>
                {tax.checks.filter((c) => c.group === g).map((c) => (
                  <tr key={c.id} className="align-top">
                    <td className="px-3 py-2">
                      <details className="group">
                        <summary className="cursor-pointer list-none text-gray-900 [&::-webkit-details-marker]:hidden">
                          {c.title} <span className="text-gray-400 group-open:hidden">›</span>
                          <div className="mt-0.5 text-xs text-gray-600">{c.detail}</div>
                        </summary>
                        <div className="mt-2 space-y-1 rounded-lg bg-gray-50 p-3 text-xs text-gray-700">
                          <p><b>Requirement:</b> {c.requirement}</p>
                          <p><b>Why it matters:</b> {c.why}</p>
                          <p><b>Evidence:</b> {c.evidence.join('; ')}</p>
                          <p className="text-gray-500">{c.reference}</p>
                        </div>
                      </details>
                    </td>
                    {assessments.map((a) => <td key={a.scenario.id} className="px-3 py-2"><CheckBadge status={a.taxonomy.checks.find((x) => x.id === c.id)!.status} /></td>)}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </section>

      {tax.missing.length > 0 && (
        <section className="space-y-2">
          <H sub={`What ${edit.scenario.name} still needs before alignment can be judged.`}>Missing data and documents</H>
          <ul className="space-y-2 text-sm">
            {tax.missing.map((c) => (
              <li key={c.id} className="rounded-lg border bg-white px-3 py-2">
                <span className="font-medium text-gray-900">{c.title}</span>
                <span className="text-gray-600"> · {c.why}</span>
                <div className="text-xs text-gray-500">Provide: {c.evidence.join('; ')}</div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3">
        <Details summary="Project data (all scenarios): eligibility, NZEB threshold, site">
          <div className="space-y-6">
            <FieldForm fields={PROJECT_FIELDS.filter((f) => ['p.new_construction', 'p.nzeb', 'p.country', 'p.residential'].includes(f.key))} {...e.p} />
            <FieldForm fields={SITE_FIELDS.filter((f) => f.key !== 'p.grid_2050')} {...e.p} />
            <Note>Climate hazards for the adaptation criterion are rated on the 2050 tab.</Note>
          </div>
        </Details>
        <Details summary={`Scenario data: ${edit.scenario.name}`}>
          <div className="space-y-6">
            <ScenarioPicker scenarios={scenarios} value={edit.scenario.id} onChange={p.setEditId} />
            <FieldForm fields={ENERGY_FIELDS.filter((f) => ['energy.primary', 'energy.tool', 'energy.as_built_epc', 'energy.airtightness', 'energy.n50'].includes(f.key))} {...e.v} />
            <FieldForm fields={TAXONOMY_FIELDS} {...e.v} />
          </div>
        </Details>
      </section>

      <Banner tone="blue">
        Preliminary self-assessment of selected criteria. It does not verify legal compliance and is not a Taxonomy alignment statement. Criteria checked against {TAXONOMY_VERSION.delegatedAct}. {TAXONOMY_VERSION.amendments}. Rule set {TAXONOMY_VERSION.ruleset}.{' '}
        <a href={TAXONOMY_VERSION.url} target="_blank" rel="noreferrer" className="underline">EUR-Lex</a>
      </Banner>
    </div>
  );
}
