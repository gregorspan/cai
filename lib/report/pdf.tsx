/**
 * PDF rendering of the report (#12) with @react-pdf/renderer, on the server (no headless browser).
 * Layout only: every number comes from `ReportModel` and is rounded here for display.
 * DejaVu Sans is embedded so Slovenian and Croatian names (č, ć, đ, ž, š) and CO₂ render.
 */
import path from 'node:path';
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { ELEMENT_TIERS, REPORT_MODULES, type ModuleCoverage, type ReportModel } from './model';

const FONT_DIR = path.join(process.cwd(), 'node_modules', 'dejavu-fonts-ttf', 'ttf');
let fontsRegistered = false;
function registerFonts() {
  if (fontsRegistered) return;
  Font.register({
    family: 'DejaVu',
    fonts: [
      { src: path.join(FONT_DIR, 'DejaVuSans.ttf') },
      { src: path.join(FONT_DIR, 'DejaVuSans-Bold.ttf'), fontWeight: 'bold' },
    ],
  });
  // Long tokens (hashes, URLs) may break anywhere; words are not hyphenated.
  Font.registerHyphenationCallback((word) => (word.length > 30 ? word.match(/.{1,16}/g) ?? [word] : [word]));
  fontsRegistered = true;
}

const s = StyleSheet.create({
  page: { fontFamily: 'DejaVu', fontSize: 8.5, paddingTop: 36, paddingBottom: 44, paddingHorizontal: 36, color: '#1f2937' },
  h1: { fontSize: 15, fontWeight: 'bold', marginBottom: 2 },
  sub: { fontSize: 9, color: '#4b5563', marginBottom: 10 },
  h2: { fontSize: 11, fontWeight: 'bold', marginTop: 12, marginBottom: 4, paddingBottom: 2, borderBottomWidth: 0.75, borderBottomColor: '#9ca3af' },
  p: { marginBottom: 3 },
  muted: { color: '#6b7280' },
  kv: { flexDirection: 'row', marginBottom: 1.5 },
  k: { width: 140, color: '#4b5563' },
  v: { flex: 1 },
  table: { marginTop: 2, marginBottom: 4 },
  tr: { flexDirection: 'row', borderBottomWidth: 0.4, borderBottomColor: '#e5e7eb', paddingVertical: 2 },
  th: { flexDirection: 'row', borderBottomWidth: 0.75, borderBottomColor: '#6b7280', paddingVertical: 2, fontWeight: 'bold' },
  total: { flexDirection: 'row', borderTopWidth: 0.75, borderTopColor: '#6b7280', paddingVertical: 2, fontWeight: 'bold' },
  num: { textAlign: 'right' },
  mono: { fontSize: 7.5 },
  footer: { position: 'absolute', bottom: 18, left: 36, right: 36, fontSize: 7, color: '#6b7280', flexDirection: 'row', justifyContent: 'space-between' },
});

const n0 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : v.toLocaleString('en-US', { maximumFractionDigits: 0 }));
const n1 = (v: number | null | undefined) =>
  v === null || v === undefined || !Number.isFinite(v)
    ? '–'
    : (Math.abs(v) < 0.05 ? 0 : v).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const t1 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : n1(v / 1000));
const pct = (v: number | null) => (v === null ? '–' : `${(v * 100).toFixed(1)} %`);
const COVERAGE: Record<ModuleCoverage, string> = { all_lines: 'declared by all lines', some_lines: 'declared by some lines', not_declared: 'not declared' };

type Col = { label: string; width: number | string; num?: boolean };
function Table({ cols, rows, totals }: { cols: Col[]; rows: (string | number)[][]; totals?: (string | number)[] }) {
  const cell = (c: Col, v: string | number, i: number) => (
    <Text key={i} style={[{ width: c.width, paddingRight: 4 }, c.num ? s.num : {}]}>{String(v)}</Text>
  );
  return (
    <View style={s.table}>
      <View style={s.th} fixed>{cols.map((c, i) => cell(c, c.label, i))}</View>
      {rows.map((r, j) => (
        <View key={j} style={s.tr} wrap={false}>{cols.map((c, i) => cell(c, r[i], i))}</View>
      ))}
      {totals && <View style={s.total} wrap={false}>{cols.map((c, i) => cell(c, totals[i], i))}</View>}
    </View>
  );
}

const KV = ({ k, v }: { k: string; v: string | number | null | undefined }) => (
  <View style={s.kv}><Text style={s.k}>{k}</Text><Text style={s.v}>{v === null || v === undefined || v === '' ? '–' : String(v)}</Text></View>
);

export function ReportDocument({ r }: { r: ReportModel }) {
  const perM2 = r.results.gfaM2 !== null;
  const u = r.uncertainty;
  return (
    <Document title={`${r.project.name} – ${r.variant.name}: life-cycle GWP report`} author="CarbonArchitect AI" subject="EN 15978 / Level(s) 1.2 life-cycle GWP" creator="CarbonArchitect AI" producer="CarbonArchitect AI">
      <Page size="A4" style={s.page}>
        <Text style={s.h1}>Life-cycle global warming potential</Text>
        <Text style={s.sub}>EPBD-style report structured along EN 15978 and Level(s) indicator 1.2 · {r.project.name} · {r.variant.name}</Text>

        <Text style={s.h2} minPresenceAhead={60}>1. Project data</Text>
        <KV k="Project" v={r.project.name} />
        <KV k="Building type" v={r.project.buildingType} />
        <KV k="Variant" v={r.variant.name} />
        <KV k="Model version" v={r.variant.modelVersion} />
        <KV k="Bill of quantities" v={r.variant.boqFilename} />
        <KV k="IFC model" v={r.variant.ifcFilename} />
        <KV k="Gross floor area" v={r.results.gfaM2 !== null ? `${n0(r.results.gfaM2)} m²` : 'not set (no per-m² values)'} />
        <KV k="Indicator" v={r.indicator} />
        <KV k="Generated" v={`${r.generatedAt.slice(0, 16).replace('T', ' ')} UTC · calc ${r.calcVersion} · method ${r.methodVersion}`} />

        <Text style={s.h2} minPresenceAhead={60}>2. Results by module</Text>
        <Table
          cols={[
            { label: 'Module', width: '38%' },
            { label: 't CO₂e', width: '14%', num: true },
            { label: perM2 ? 'kg CO₂e/m²' : '', width: '14%', num: true },
            { label: 'Share', width: '10%', num: true },
            { label: 'Coverage', width: '24%' },
          ]}
          rows={r.results.modules.map((m) => [
            m.inTotal ? m.label : `${m.label}, not in total`,
            t1(m.kgCo2e),
            perM2 ? n1(m.perM2) : '',
            pct(m.shareOfTotal),
            COVERAGE[m.coverage],
          ])}
          totals={['Total A1–C4 (declared stages, D excluded)', t1(r.results.total), perM2 ? n1(r.results.totalPerM2) : '', r.results.total !== 0 ? '100.0 %' : '–', '']}
        />
        <Text style={[s.p, s.muted]}>Module D is reported separately and never added to the total. A stage an EPD does not declare is “not declared”, not zero.</Text>

        <Text style={s.h2} minPresenceAhead={60}>3. System boundary</Text>
        <Text style={s.p}>Modules with results: {r.systemBoundary.modulesReported.join(', ') || 'none'}.</Text>
        <Table
          cols={[{ label: 'Stage', width: '15%' }, { label: 'Module', width: '15%' }, { label: 'Counted lines declaring it', width: '30%', num: true }, { label: 'Coverage', width: '25%' }, { label: 'In total', width: '15%' }]}
          rows={r.systemBoundary.stages.map((x) => [x.stage, x.module, `${x.declaredBy} / ${r.elements.linesCounted}`, COVERAGE[x.coverage], x.inTotal ? 'yes' : 'no (separate)'])}
        />
        {r.systemBoundary.notes.map((n, i) => <Text key={i} style={[s.p, s.muted]}>{n}</Text>)}

        <Text style={s.h2} minPresenceAhead={60}>4. Building elements covered</Text>
        <Text style={s.p}>{r.elements.linesCounted} of {r.elements.linesTotal} material lines are counted. {r.elements.notes.join(' ')}</Text>
        <Table
          cols={[{ label: 'Tier / IFC class', width: '55%' }, { label: 'Lines', width: '11%', num: true }, { label: 'A1–A3 t CO₂e', width: '17%', num: true }, { label: 'A1–C4 t CO₂e', width: '17%', num: true }]}
          rows={r.elements.groups.flatMap((g) => [
            [ELEMENT_TIERS.find((t) => t.key === g.tier)!.label, g.lines, t1(g.a1a3), t1(g.aToC)],
            ...g.elementTypes.map((e) => [`· ${e.elementType}`, e.lines, t1(e.a1a3), t1(e.aToC)]),
          ])}
        />

        <Text style={s.h2} minPresenceAhead={60}>5. Results by storey</Text>
        {r.storeys ? (
          <>
            <Table
              cols={[
                { label: 'Storey', width: '28%' },
                { label: 'Lines', width: '8%', num: true },
                ...REPORT_MODULES.filter((m) => m.key !== 'D').map((m) => ({ label: m.key, width: '12%', num: true })),
                { label: 'Total t CO₂e', width: '16%', num: true },
              ]}
              rows={r.storeys.rows.map((x) => [x.elevation !== null ? `${x.name} (${x.elevation} m)` : x.name, x.lines, t1(x.modules['A1-A3']), t1(x.modules['A4-A5']), t1(x.modules.B), t1(x.modules.C), t1(x.total)])}
              totals={['Total', '', '', '', '', '', t1(r.storeys.total)]}
            />
            {r.storeys.notes.map((n, i) => <Text key={i} style={[s.p, s.muted]}>{n}</Text>)}
          </>
        ) : (
          <Text style={s.p}>No IFC model with storeys is attached to this variant.</Text>
        )}

        <Text style={s.h2} minPresenceAhead={60}>6. Biogenic carbon</Text>
        <KV k="Uptake A1–A3" v={`${t1(r.biogenic.uptakeA1A3)} t CO₂e`} />
        <KV k="Release C3–C4" v={`${t1(r.biogenic.releaseC3C4)} t CO₂e`} />
        <KV k="Net biogenic A1–C4" v={`${t1(r.biogenic.net)} t CO₂e`} />
        <KV k="Total excl. biogenic" v={`${t1(r.biogenic.totalExcludingBiogenic)} t CO₂e (GWP-fossil + GWP-luluc where declared)`} />
        <Text style={[s.p, s.muted]}>{r.biogenic.note}</Text>

        <Text style={s.h2} minPresenceAhead={60}>7. Uncertainty</Text>
        {u ? (
          <>
            <Table
              cols={[{ label: 'Result', width: '28%' }, { label: 'Calculated t', width: '18%', num: true }, { label: 'Median t', width: '18%', num: true }, { label: 'P5–P95 t', width: '20%', num: true }, { label: perM2 ? 'P5–P95 kg/m²' : '', width: '16%', num: true }]}
              rows={[
                ['Total A1–C4', t1(u.total.deterministic), t1(u.total.median), `${t1(u.total.p5)} – ${t1(u.total.p95)}`, u.total.perM2 ? `${n0(u.total.perM2.p5)} – ${n0(u.total.perM2.p95)}` : ''],
                ['A1–A3', t1(u.a1a3.deterministic), t1(u.a1a3.median), `${t1(u.a1a3.p5)} – ${t1(u.a1a3.p95)}`, u.a1a3.perM2 ? `${n0(u.a1a3.perM2.p5)} – ${n0(u.a1a3.perM2.p95)}` : ''],
              ]}
            />
            <Text style={[s.p, s.muted]}>{u.note}</Text>
          </>
        ) : (
          <Text style={s.p}>Uncertainty was not calculated.</Text>
        )}

        <Text style={s.h2} minPresenceAhead={60}>8. National limit value</Text>
        {r.limitCheck ? (
          <Text style={s.p}>{r.limitCheck.label}: {n1(r.limitCheck.value)} vs limit {n1(r.limitCheck.limit)} {r.limitCheck.unit}: {r.limitCheck.pass === null ? 'not comparable' : r.limitCheck.pass ? 'PASS' : 'FAIL'} ({r.limitCheck.source})</Text>
        ) : (
          <Text style={s.p}>No national method or limit value has been published for this report yet, so no pass/fail check is made. The results above are informative.</Text>
        )}

        <Text style={s.h2} minPresenceAhead={60}>9. Data sources</Text>
        <Text style={s.p}>{r.dataSources.length} EPDs behind the counted lines, validity judged on {r.generatedAt.slice(0, 10)}.</Text>
        <Table
          cols={[{ label: 'Product / manufacturer', width: '25%' }, { label: 'Scheme', width: '12%' }, { label: 'EPD number', width: '18%' }, { label: 'Standard', width: '14%' }, { label: 'Valid until', width: '21%' }, { label: 'A1–C4 t', width: '10%', num: true }]}
          rows={r.dataSources.map((d) => [
            `${d.productName}${d.manufacturer ? ` · ${d.manufacturer}` : ''}`,
            d.scheme ?? '–',
            d.number ?? d.externalId,
            d.standard ?? '–',
            `${d.validUntil ?? '–'}${d.validity === 'expired' ? ' (expired)' : d.validity === 'unknown' ? ' (unknown)' : ''}`,
            t1(d.aToC),
          ])}
        />

        {r.excluded.length > 0 && (
          <>
            <Text style={s.h2} minPresenceAhead={60}>10. Lines not counted</Text>
            <Text style={s.p}>These lines have no reliable EPD or conversion yet, so their carbon is not in the totals above.</Text>
            <Table
              cols={[{ label: 'Row', width: '8%' }, { label: 'Material', width: '32%' }, { label: 'Reason', width: '60%' }]}
              rows={r.excluded.map((e) => [e.rowIndex, e.material, e.reason])}
            />
          </>
        )}

        <Text style={s.h2} minPresenceAhead={60}>{r.excluded.length > 0 ? '11' : '10'}. Carbon receipt</Text>
        {r.receipt ? (
          <>
            <KV k="Receipt" v={`#${r.receipt.id ?? '–'} · ${r.receipt.signed ? 'signed (HMAC)' : 'unsigned'} · ${r.receipt.generatedAt}`} />
            <KV k="SHA-256" v={r.receipt.sha256} />
            <Text style={[s.p, s.muted]}>Every kg CO₂e in this report can be traced and re-checked line by line on the public verifier page with the receipt id and this hash.</Text>
          </>
        ) : (
          <Text style={s.p}>No receipt.</Text>
        )}

        <View style={s.footer} fixed>
          <Text>{r.project.name} · {r.variant.name} · {r.receipt ? `receipt sha256 ${r.receipt.sha256.slice(0, 16)}…` : 'no receipt'}</Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

export async function renderReportPdf(r: ReportModel): Promise<Buffer> {
  registerFonts();
  return renderToBuffer(<ReportDocument r={r} />);
}
