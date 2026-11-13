import { renderPdf, type PdfLine } from '@/lib/pdf/simple';
import type { ReceiptEnvelope } from './receipt';
import type { VerifyReport } from './verify';

const fmt = (n: number | null) => (n === null ? 'n/a' : n.toLocaleString('en-US', { maximumFractionDigits: 1 }));

export function verificationReportPdf(env: ReceiptEnvelope, report: VerifyReport, checkedAt: Date): Uint8Array {
  const p = env.payload;
  const lines: PdfLine[] = [
    { text: 'CarbonArchitect AI - Receipt verification report', size: 16, bold: true },
    { text: report.verified ? 'Result: VERIFIED' : `Result: ISSUES FOUND (${report.issueCount})`, size: 13, bold: true, gap: 8 },
    { text: `Project: ${p.project.name}   Variant: ${p.variant.name}`, gap: 6 },
    { text: `Receipt #${env.receipt_id ?? '-'}   generated ${p.generated_at}   calc ${p.calc_version}` },
    { text: `sha256 ${env.sha256}` },
    { text: `Checked ${checkedAt.toISOString()}` },
    { text: `Totals: A1-A3 ${fmt(p.totals['A1-A3'])} kg CO2e; A-C declared ${fmt(p.totals['A-C_declared'])} kg CO2e; D ${fmt(p.totals.D)} kg CO2e (reported separately)`, gap: 6 },
    { text: `${p.lines.length} lines, ${p.excluded_lines.length} excluded lines` },
  ];
  for (const c of report.checks) {
    lines.push({ text: `[${c.status.toUpperCase()}] ${c.title}`, bold: true, size: 11, gap: 10 });
    for (const i of c.issues) lines.push({ text: `  - ${i}`, size: 9 });
    for (const n of c.notes) lines.push({ text: `  note: ${n}`, size: 9 });
  }
  return renderPdf(lines);
}
