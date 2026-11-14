/**
 * BREEAM Materials readiness report (XLSX). A readiness report, not a certification assessment:
 * it separates actual project data, research-based reference rules and missing requirements,
 * and ends with a source appendix. Pure apart from the XLSX writer.
 */
import * as XLSX from 'xlsx';
import { SOURCES } from './catalog';
import type { BreeamOverview } from './evaluate';
import { targetLabel } from './evaluate';

export type BreeamReport = { generatedAt: string; project: { name: string }; isDemo: boolean; overview: BreeamOverview };

type Cell = string | number | null;

export function breeamReportSheets(r: BreeamReport): Record<string, Cell[][]> {
  const o = r.overview;
  const c = o.context;
  const summary: Cell[][] = [
    ['BREEAM Materials readiness report'],
    [o.disclaimer],
    [],
    ['Project', r.project.name],
    ['Generated', r.generatedAt],
    ['Demo / test data', r.isDemo ? 'yes' : 'no'],
    ['Catalog version', o.catalogVersion],
    ['Design variant', o.design?.variantName ?? '—'],
    ['Country', c.country ?? '—'],
    ['Building type', c.buildingType ?? '—'],
    ['Fit-out', c.fitOut ?? '—'],
    ['Stage', c.stage ?? '—'],
    ['GIA m²', c.giaM2 ?? '—'],
    ['GIA source', c.giaSource ?? '—'],
    ['Target rating (aspiration only)', o.targetRating ? targetLabel(o.targetRating) : '—'],
    ['Official credits awarded', 'none — no verified v7.1 rule'],
    ['Weighted BREEAM score', 'not computed'],
    [],
    ['Issue', 'Name', 'Data readiness', 'Evidence readiness', 'Rule status', 'Evidence ready', 'Missing', 'Needs review', 'Not applicable'],
    ...o.issues.map((i) => [i.issueCode, i.issue.name, i.dataReadiness, i.evidenceReadiness, i.ruleStatus, i.evidenceCounts.ready, i.evidenceCounts.missing, i.evidenceCounts.needsReview, i.evidenceCounts.notApplicable]),
    [],
    ...o.targetStatement.map((s) => [s]),
    ...('reasons' in o.weightedScore ? o.weightedScore.reasons.map((s) => ['Weighted score blocked', s]) : []),
  ];
  const checks: Cell[][] = [['Issue', 'Check', 'Dimension', 'Outcome', 'Project data / finding'], ...o.issues.flatMap((i) => i.checks.map((k) => [i.issueCode, k.label, k.dimension, k.outcome, k.detail]))];
  const actions: Cell[][] = [['Priority', 'Issue', 'Action', 'Detail', 'Impact', 'Owner', 'Basis'], ...o.actions.map((a) => [a.priority, a.issueCode, a.title, a.detail, a.impact, a.owner, a.basis])];
  const reference: Cell[][] = [
    ['Historical / research reference values — not v7.1 credits, not summed'],
    ['Issue', 'Reference', 'Value', 'Source', 'Source status', 'Printed pages'],
    ...o.issues.flatMap((i) => i.issue.reference.map((v) => [i.issueCode, v.label, String(v.value), v.provenance.sourceId, v.provenance.sourceStatus, v.provenance.printPages])),
  ];
  const mat02 = o.issues.find((i) => i.issueCode === 'Mat 02');
  const inv = (mat02?.facts.inventory as { products: { productName: string; manufacturer: string | null; documentCode: string | null; programmeOperator: string | null; kind: string | null; category: string | null; validityAtSpecification: string; problems: string[] }[] } | undefined)?.products ?? [];
  const epd: Cell[][] = [
    ['Product', 'Manufacturer', 'EPD number', 'Programme operator', 'EPD kind (team)', 'Category (team)', 'Valid at specification', 'Problems'],
    ...inv.map((p) => [p.productName, p.manufacturer, p.documentCode, p.programmeOperator, p.kind, p.category, p.validityAtSpecification, p.problems.join('; ')]),
  ];
  const sources: Cell[][] = [['Id', 'Title', 'Publisher', 'Version', 'Date', 'Status', 'Reviewed', 'Use', 'URL'], ...Object.values(SOURCES).map((s) => [s.id, s.title, s.publisher, s.version, s.date, s.status, s.reviewed, s.use, s.url])];
  return { Summary: summary, Checks: checks, Actions: actions, 'Mat 02 EPDs': epd, 'Reference (research)': reference, Sources: sources };
}

export function renderBreeamXlsx(r: BreeamReport): Buffer {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(breeamReportSheets(r))) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
