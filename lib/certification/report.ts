/**
 * Certification readiness report (spec §16): a pure data model rendered as XLSX (SheetJS) and as
 * a text PDF (lib/pdf/simple.ts). Values are copied from the computed assessment, never recalculated.
 */
import * as XLSX from 'xlsx';
import { renderPdf, type PdfLine } from '@/lib/pdf/simple';
import type { ReadinessAssessment } from './assessment';
import type { Hotspot } from './rules/embodied-carbon';

type Cell = string | number | boolean | null;

export type ReadinessReport = {
  generatedAt: string;
  project: { name: string; buildingType: string | null };
  scheme: string;
  catalogVersion: string;
  edition: string;
  isDemo: boolean;
  target: string | null;
  assessment: ReadinessAssessment;
  actionStates: Record<string, string>;
};

const STATUS = (s: string) => s.replace(/_/g, ' ').toLowerCase();
const t = (kg: number) => Math.round(kg / 100) / 10;

export const DISCLAIMER =
  'This is an internal readiness assessment produced by CarbonArchitect AI. It is not an official LEED certification, LEED review or GBCI decision, and points shown as substantiated, potential or declared are not awarded points. LEED is a trademark of the U.S. Green Building Council; CarbonArchitect is not affiliated with USGBC or GBCI.';

export function reportSheets(r: ReadinessReport): Record<string, Cell[][]> {
  const a = r.assessment;
  const f = a.forecast;
  const mrp2 = a.results.find((x) => x.criterion.code === 'MRp2');
  const mrc2 = a.results.find((x) => x.criterion.code === 'MRc2');
  const hotspots = (mrp2?.evaluator?.facts.hotspots as Hotspot[] | undefined) ?? [];
  const comparison = mrc2?.evaluator?.facts.comparison as { baselineKg: number; proposedKg: number; reductionPct: number | null; basis: string } | null | undefined;
  return {
    Summary: [
      ['CarbonArchitect AI: certification readiness report'],
      [DISCLAIMER],
      [],
      ['Project', r.project.name],
      ['Building type', r.project.buildingType],
      ['Certification system', r.scheme],
      ['Catalog version', r.catalogVersion],
      ['Rating-system edition', r.edition],
      ['Assessment date', r.generatedAt],
      ['Demo data', r.isDemo ? 'yes — not a real project assessment' : 'no'],
      ['Desired level', r.target ?? 'not set'],
      [],
      ['Points (kept separate; not added together)', 'Points'],
      ['Internally substantiated', a.totals.substantiated],
      ['Additional potential', a.totals.potential],
      ['User-declared (unverified)', a.totals.declared],
      ['Officially awarded', a.totals.official],
      ['Available in the scorecard', a.scheme.totalPoints],
      [],
      ['Forecast'],
      ...f.statements.map((s) => [s]),
      ...(f.levelRequirements.length ? [['Level requirements beyond points'], ...f.levelRequirements.map((q) => [q.text])] : []),
      [],
      ['Criteria by status'],
      ...Object.entries(a.counts).map(([s, n]) => [STATUS(s), n]),
    ],
    Prerequisites: [
      ['Code', 'Prerequisite', 'Status', 'Why', 'Missing'],
      ...a.results.filter((x) => x.criterion.type === 'prerequisite').map((x) => [x.criterion.code, x.criterion.name, STATUS(x.status), x.statusReason, x.missing.join('; ')]),
    ],
    Criteria: [
      ['Code', 'Criterion', 'Category', 'Type', 'Max points', 'Status', 'Substantiated', 'Potential', 'Declared', 'Official', 'Automation', 'Evidence (provided/required)', 'Missing', 'Source'],
      ...a.results.map((x) => [
        x.criterion.code,
        x.criterion.name,
        x.criterion.categoryCode,
        x.criterion.type,
        x.criterion.maxPoints,
        STATUS(x.status),
        x.points.substantiated,
        x.points.potential,
        x.points.declared,
        x.points.official,
        x.criterion.automation,
        `${x.evidenceCompleteness.provided}/${x.evidenceCompleteness.required}`,
        x.missing.join('; '),
        x.criterion.sources[0]?.url ?? null,
      ]),
    ],
    'Missing evidence': [
      ['Code', 'Requirement', 'Outcome', 'Detail'],
      ...a.results.flatMap((x) => x.requirements.filter((q) => q.outcome === 'missing' || q.outcome === 'fail').map((q) => [x.criterion.code, q.label, q.outcome, q.detail])),
    ],
    Actions: [
      ['Priority', 'Criterion', 'Action', 'Explanation', 'Points impact', 'Human review', 'State'],
      ...a.actions.map((x) => [x.priority, x.criterionCode, x.title, x.explanation, x.pointsImpact, x.humanReview, r.actionStates[x.key] ?? 'open']),
    ],
    'Embodied carbon': [
      ['MRp2 design variant', (mrp2?.evaluator?.facts.variantName as string | undefined) ?? 'not chosen'],
      ['Counted A1–A3 in scope (t CO2e)', typeof mrp2?.evaluator?.facts.totalA1a3Kg === 'number' ? t(mrp2.evaluator.facts.totalA1a3Kg as number) : null],
      [],
      ['Hotspot', 'Materials', 'A1–A3 (t CO2e)', 'Share %', 'EPDs'],
      ...hotspots.map((h) => [h.label, h.materials.join(', '), t(h.a1a3Kg), Math.round(h.sharePct * 10) / 10, h.epds.map((e) => `${e.productName}${e.documentCode ? ` (${e.documentCode})` : ''}`).join('; ')]),
      [],
      ['MRc2 comparison basis', comparison?.basis ?? null],
      ['Baseline (t CO2e)', comparison ? t(comparison.baselineKg) : null],
      ['Proposed (t CO2e)', comparison ? t(comparison.proposedKg) : null],
      ['Reduction %', comparison?.reductionPct != null ? Math.round(comparison.reductionPct * 10) / 10 : null],
      ['Indicative whole-building LCA band (not counted)', (mrc2?.evaluator?.facts.indicativeWblcaPoints as number | null | undefined) ?? null],
      [],
      ['Methodological assumptions and limitations'],
      ...[...(mrp2?.evaluator?.limitations ?? []), ...(mrc2?.evaluator?.limitations ?? [])].map((l) => [l]),
    ],
    References: [
      ['Catalog gaps'],
      ...a.scheme.gaps.map((g) => [g]),
      [],
      ['Sources'],
      ...[...new Map(a.results.flatMap((x) => x.criterion.sources).map((s) => [s.url, s])).values()].map((s) => [s.label, s.url]),
      [],
      ['Minimum program requirements (not assessed automatically)'],
      ...a.scheme.mprs.map((m) => [m.name, m.summary]),
    ],
  };
}

export function renderReadinessXlsx(r: ReadinessReport): Buffer {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(reportSheets(r))) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function renderReadinessPdf(r: ReadinessReport): Uint8Array {
  const a = r.assessment;
  const L: PdfLine[] = [
    { text: 'Certification readiness report', size: 16, bold: true },
    { text: `${r.project.name} · ${r.scheme}`, size: 11 },
    { text: `Assessment date ${r.generatedAt} · catalog ${r.catalogVersion}${r.isDemo ? ' · DEMO DATA' : ''}`, size: 9 },
    { text: DISCLAIMER, size: 8, gap: 10 },
    { text: 'Points (kept separate)', bold: true },
    { text: `Internally substantiated: ${a.totals.substantiated} · Potential: ${a.totals.potential} · Declared (unverified): ${a.totals.declared} · Official: ${a.totals.official} · Available: ${a.scheme.totalPoints}`, size: 10 },
    { text: `Desired level: ${r.target ?? 'not set'}`, size: 10, gap: 6 },
    ...a.forecast.statements.map((s) => ({ text: `- ${s}`, size: 9 })),
    ...a.forecast.levelRequirements.map((q) => ({ text: `- Level requirement: ${q.text}`, size: 9 })),
    { text: 'Prerequisites', bold: true, gap: 10 },
    ...a.results.filter((x) => x.criterion.type === 'prerequisite').map((x) => ({ text: `${x.criterion.code} ${x.criterion.name}: ${STATUS(x.status)}`, size: 9 })),
    { text: 'Credits', bold: true, gap: 10 },
    ...a.results
      .filter((x) => x.criterion.type === 'credit')
      .map((x) => ({ text: `${x.criterion.code} ${x.criterion.name} (max ${x.criterion.maxPoints ?? '?'}): ${STATUS(x.status)} · potential ${x.points.potential} · declared ${x.points.declared}`, size: 9 })),
    { text: 'Embodied carbon', bold: true, gap: 10 },
    ...reportSheets(r)['Embodied carbon'].filter((row) => row.length && row[0] !== null).map((row) => ({ text: row.filter((c) => c !== null && c !== '').join(' · '), size: 9 })),
    { text: 'Recommended actions', bold: true, gap: 10 },
    ...a.actions.slice(0, 40).map((x) => ({ text: `[${x.criterionCode}] ${x.title}${x.humanReview ? ' (needs human review)' : ''}`, size: 9 })),
    { text: 'References', bold: true, gap: 10 },
    ...[...new Map(a.results.flatMap((x) => x.criterion.sources).map((s) => [s.url, s])).values()].map((s) => ({ text: `${s.label}: ${s.url}`, size: 8 })),
    ...a.scheme.gaps.map((g) => ({ text: `Gap: ${g}`, size: 8 })),
  ];
  return renderPdf(L);
}

export function readinessFilename(project: string, ext: 'pdf' | 'xlsx'): string {
  const slug = project.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'project';
  return `leed-readiness_${slug}.${ext}`;
}
