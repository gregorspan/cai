import Link from 'next/link';
import { currentQualityFlags, todayIso } from '@/lib/epd/quality';
import { fmtKg, fmtT } from '@/lib/format';
import { moduleChartData, pageTeam, stageGroupData, storeyChartData, variantView } from '@/lib/views';
import { ModuleChart, StageGroupChart, StoreyChart } from '@/components/carbon/charts';
import { BiogenicToggle } from '@/components/carbon/biogenic-toggle';
import { getIncludeBiogenic } from '@/lib/prefs';
import { Banner, Locked, StatTile, StatusChip, Td, Th } from '@/components/carbon/ui';
import { Provenance, type ProvenanceInfo, type ResultStampInfo } from '@/components/carbon/provenance';
import { a1a3Provenance, withQuantitySource } from '@/components/carbon/provenance-data';
import { MaterialsTable, type MaterialLayerRow, type MaterialRow } from './materials-table';
import { buildUpText, looksLikeBuildUp } from '@/lib/layers/layers';
import { OptimizePanel } from './optimize-panel';
import { ReceiptPanel } from './receipt-panel';
import { AssistantPanel } from './assistant-panel';
import { NewVersionForm } from './new-version-form';
import { cn } from '@/lib/utils';
import { Term } from '@/components/carbon/term';
import { CompletenessSummaryPanel } from '@/components/carbon/completeness';
import { assessVariant, siblingTotals } from '@/lib/completeness/load';
import { CompletenessIssues } from './completeness-panel';
import { LazyModelViewer } from '@/components/carbon/model-viewer-lazy';
import { attributeToElements } from '@/lib/heatmap/attribution';

export const dynamic = 'force-dynamic';

const TABS = [
  ['overview', 'Overview', 'How much carbon this design causes and where it comes from.'],
  ['model', '3D', 'The building in 3D, coloured by how much carbon each element causes (a heatmap). Click an element to see its ledger entry.'],
  ['materials', 'Materials', 'Each material line, the EPD (verified product data) matched to it, and its carbon. Check and correct matches here.'],
  ['completeness', 'Missing data', 'Missing, incomplete or unreliable data, ranked by how much it could change the GWP, with where to get it.'],
  ['ifc', 'IFC elements', 'The building elements (walls, slabs, windows…) from the 3D model and the material lines they link to.'],
  ['optimize', 'Optimize', 'Let the app suggest lower-carbon alternatives for the biggest sources.'],
  ['receipt', 'Receipt', 'Create a file that proves how every number was calculated, so others can check it.'],
  ['assistant', 'Ask', 'Ask questions about this variant; every number in an answer links to its line item or EPD.'],
] as const;

type LedgerEntry = { stage: string; kgCo2e: number; methodVersion: string; calcVersion: string; createdAt: Date; epdVersion: Date | null; isCurrent: boolean };

/** Adds the stored A1-A3 result stamp (current row) and earlier superseded rows to the evidence. */
function withStamp(p: ProvenanceInfo | null, entries: LedgerEntry[]): ProvenanceInfo | null {
  if (!p) return p;
  const toInfo = (e: LedgerEntry): ResultStampInfo => ({
    kgCo2e: e.kgCo2e,
    methodVersion: e.methodVersion,
    calcVersion: e.calcVersion,
    at: e.createdAt.toISOString(),
    epdVersion: e.epdVersion ? e.epdVersion.toISOString() : null,
  });
  const a1a3 = entries.filter((e) => e.stage === 'A1-A3');
  const current = a1a3.find((e) => e.isCurrent);
  return { ...p, stamp: current ? toInfo(current) : null, history: a1a3.filter((e) => !e.isCurrent).slice(0, 5).map(toInfo) };
}

export default async function VariantPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; vid: string }>;
  searchParams: Promise<{ tab?: string; v?: string }>;
}) {
  const { id, vid } = await params;
  const sp = await searchParams;
  const tab = sp.tab ?? 'overview';
  const { teamId, ent } = await pageTeam();
  const includeBiogenic = await getIncludeBiogenic();
  const v = await variantView(teamId, Number(id), Number(vid), ent.allStages, sp.v ? Number(sp.v) : null, includeBiogenic);
  const { result, variant, project } = v;
  const base = `/projects/${project.id}/variants/${variant.id}`;
  // Older versions are addressed with ?v=<number>; the latest is the default URL.
  const vq = !v.isLatest && v.version ? `&v=${v.version.versionNumber}` : '';
  const latestNumber = v.versions[0]?.versionNumber ?? null;

  const today = todayIso();
  const rows: MaterialRow[] = result.lines.map((l) => {
    const line = v.data.lineRows.find((x) => x.id === l.lineItemId)!;
    const lineLayers = v.data.layerRows.filter((x) => x.lineItemId === l.lineItemId);
    // A line calculated per layer has no match of its own (it was removed when the split was confirmed).
    const m = l.layers ? undefined : v.data.matchRows.get(l.lineItemId);
    const epd = m?.epdId ? v.data.epds.get(m.epdId) : undefined;
    const layerRows: MaterialLayerRow[] = lineLayers.map((x) => {
      const r = l.layers?.find((p) => p.layerId === x.id);
      const e = x.epdId ? v.data.epds.get(x.epdId) : undefined;
      return {
        id: x.id,
        index: x.layerIndex,
        material: x.materialText,
        thicknessM: x.thicknessM,
        quantity: x.quantity,
        unit: x.unit,
        source: x.source,
        confirmed: x.confirmed,
        status: x.matchStatus,
        confidence: x.matchStatus ? x.confidence : null,
        reasoning: x.reasoning,
        epd: e ? { name: e.productName, url: e.sourceUrl, declared: `${e.declaredUnitAmount} ${e.declaredUnit}` } : null,
        conversion: r?.conversion.note || null,
        a1a3: r?.a1a3 ?? null,
        included: r?.included ?? false,
        exclusionReason: r?.exclusionReason ?? null,
      };
    });
    return {
      layers: layerRows,
      canSplit: !lineLayers.length && (l.unit === 'm2' || l.unit === 'm3') && looksLikeBuildUp(buildUpText(line)),
      lineItemId: l.lineItemId,
      rowIndex: l.rowIndex,
      code: line.code,
      description: l.description,
      material: l.materialText,
      quantity: l.quantity,
      unit: l.unit,
      quantitySource: line.source,
      status: l.layers ? l.effectiveStatus : (m?.status ?? null),
      confidence: l.layers ? null : (m?.confidence ?? null),
      reasoning: m?.reasoning ?? null,
      epd: epd
        ? { id: epd.id, name: epd.productName, manufacturer: epd.manufacturer, url: epd.sourceUrl, code: epd.documentCode, flags: currentQualityFlags(epd.qualityFlags, epd.validUntil, today), validUntil: epd.validUntil, scheme: epd.scheme, standard: epd.standard, source: epd.source, declared: `${epd.declaredUnitAmount} ${epd.declaredUnit}`, confirmed: epd.confirmed, page: epd.pdfPage }
        : null,
      conversion: l.conversion.note || m?.conversionNote || null,
      factor: l.conversion.factor,
      a1a3: l.a1a3,
      provenance: withStamp(withQuantitySource(a1a3Provenance(l), line.source), v.ledger.history.get(l.lineItemId) ?? []),
      included: l.included,
      exclusionReason: l.exclusionReason,
      declaredStages: l.declaredStages,
      biogenicNote: l.biogenicNote,
    };
  });

  // Missing data (#23): computed on the fly; the gap to sibling variants is only needed where issues are shown.
  const assessment = assessVariant({
    data: v.data,
    result,
    elements: v.ifcElements,
    allStages: ent.allStages,
    siblingTotalsKg: v.isLatest && (tab === 'overview' || tab === 'completeness') ? await siblingTotals(project.id, variant.id) : [],
  });
  const completeness = assessment.summary;

  const tabInfo = TABS.find(([key]) => key === tab)?.[2];
  const total = result.totals['A1-A3'];
  const top = result.hotspots[0];
  const topShare = top && total ? ((top.a1a3 ?? 0) / total) * 100 : null;

  // Per-element carbon for the 3D heatmap (#9): counted lines split over their elements (lib/heatmap).
  const heat = tab === 'model' && v.isLatest ? attributeToElements(result.lines, v.data.lineRows, v.ifcElements) : null;

  const lineName = new Map(result.lines.map((l) => [l.lineItemId, `${l.materialText} · ${l.description}`]));

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8 space-y-6">
      <div>
        <Link href={`/projects/${project.id}`} className="text-sm text-gray-500 hover:underline">← {project.name}</Link>
        <div className="mt-1 flex items-center gap-3">
          <h1 className="text-2xl font-semibold text-gray-900">{variant.name}</h1>
          <StatusChip status={variant.status} />
        </div>
        <p className="text-xs text-gray-500">
          {v.version ? v.version.sourceFileName : `${variant.boqFilename}${variant.ifcFilename ? ` + ${variant.ifcFilename}` : ''}`} · calc {result.calcVersion}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          {v.versions.length > 0 && <span className="text-gray-500">Model version:</span>}
          {[...v.versions].reverse().map((ver) => {
            const current = ver.id === v.version?.id;
            const href = ver.versionNumber === latestNumber ? `${base}?tab=${tab}` : `${base}?tab=${tab}&v=${ver.versionNumber}`;
            return (
              <Link
                key={ver.id}
                href={href}
                title={[`Imported ${ver.createdAt.toISOString().slice(0, 16).replace('T', ' ')}`, ver.sourceFileName, ver.note].filter(Boolean).join('\n')}
                className={cn('rounded-full border px-2 py-0.5', current ? 'border-gray-900 bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-50')}
              >
                v{ver.versionNumber}{ver.versionNumber === latestNumber ? ' (latest)' : ''}
              </Link>
            );
          })}
          {v.isLatest && <NewVersionForm variantId={variant.id} projectId={project.id} />}
        </div>
        {v.isLatest && variant.status === 'ready' && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-gray-500" title="Life-cycle GWP report structured along EN 15978 and Level(s) indicator 1.2: modules A1–A3, A4–A5, B, C and D, per m², per storey, biogenic carbon, uncertainty range, EPD sources and the receipt hash.">
              EPBD-style report:
            </span>
            {ent.reportExport ? (
              <>
                <a href={`/api/variants/${variant.id}/report?format=pdf`} download className="rounded-full border px-2 py-0.5 text-gray-700 hover:bg-gray-50">Download PDF</a>
                <a href={`/api/variants/${variant.id}/report?format=xlsx`} download className="rounded-full border px-2 py-0.5 text-gray-700 hover:bg-gray-50">Download XLSX</a>
              </>
            ) : (
              <Link href="/pricing" className="rounded-full border border-dashed px-2 py-0.5 text-gray-500 hover:bg-gray-50">🔒 PDF and XLSX export with Studio</Link>
            )}
          </div>
        )}
      </div>

      {!v.isLatest && v.version && (
        <Banner tone="blue">
          You are viewing version {v.version.versionNumber} of {latestNumber} (imported {v.version.createdAt.toISOString().slice(0, 10)}{v.version.note ? `, “${v.version.note}”` : ''}). Older versions are read-only.{' '}
          <Link href={`${base}?tab=${tab}`} className="underline">Open the latest version.</Link>
        </Banner>
      )}

      {v.quarry.online === false && <Banner>Quarry offline, using cached data.</Banner>}
      {variant.ifcWarning && <Banner tone="blue">{variant.ifcWarning}</Banner>}
      {v.isLatest && variant.status !== 'ready' && (
        <Banner tone={variant.status === 'error' ? 'red' : 'blue'}>
          Matching is not finished ({variant.status}). <Link href={`/projects/${project.id}`} className="underline">Resume matching on the project page.</Link>
          {variant.statusMessage && <span className="mt-1 block whitespace-pre-wrap text-xs">{variant.statusMessage}</span>}
        </Banner>
      )}

      <nav className="flex gap-1 border-b">
        {TABS.map(([key, label]) => (
          <Link key={key} href={`${base}?tab=${key}${vq}`} className={cn('-mb-px border-b-2 px-3 py-2 text-sm', tab === key ? 'border-gray-900 font-medium text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-800')}>
            {label}
          </Link>
        ))}
      </nav>
      {tabInfo && <p className="-mt-3 text-sm text-gray-600">{tabInfo}</p>}

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white px-4 py-2">
            <BiogenicToggle on={includeBiogenic} />
            <span className="text-xs text-gray-500">
              {includeBiogenic
                ? 'Showing GWP-total (incl. biogenic carbon).'
                : 'Showing GWP-fossil + GWP-luluc (biogenic carbon excluded) where the EPD declares the split.'}
              {result.biogenic.linesWithoutSplit > 0 && <> {result.biogenic.linesWithoutSplit} counted lines: biogenic data not available, GWP-total used either way.</>}
            </span>
          </div>
          {total !== null && total !== undefined && total > 0 && (
            <div className="rounded-xl border bg-white p-4 text-sm text-gray-700">
              <b className="text-gray-900">In short:</b> making the materials for this design releases about{' '}
              <b className="text-gray-900">{fmtT(total)} tonnes of CO₂e</b>
              {result.totals.perM2A1A3 ? <> ({fmtKg(result.totals.perM2A1A3, 0)} kg per m² of floor area)</> : null}.
              {top && topShare !== null && <> The biggest single source is <b className="text-gray-900">{top.materialText}</b> ({topShare.toFixed(0)}% of the total).</>}
              {result.coverage.linesIncluded < result.coverage.linesTotal && (
                <> {result.coverage.linesTotal - result.coverage.linesIncluded} of {result.coverage.linesTotal} material lines are not counted yet, so the total is incomplete; see below.</>
              )}
              {!completeness.complete && (
                <> This is <b className="text-gray-900">not a complete building total</b>: {completeness.incompleteReasons.join('; ')}.</>
              )}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label={<>Product stage <Term k="a1a3" /></>} value={fmtT(result.totals['A1-A3'])} unit="t CO₂e" hint={`${includeBiogenic ? 'Making the materials (GWP-total)' : 'Making the materials (excl. biogenic)'}${completeness.complete ? '' : ' · partial, see completeness'}`} />
            <StatTile label={<Term k="ac">A–C (declared stages)</Term>} value={ent.allStages ? fmtT(result.totals['A-C_declared']) : '🔒'} unit={ent.allStages ? 't CO₂e' : undefined} hint={ent.allStages ? 'Whole life, as far as the EPDs declare it' : 'Studio plan'} />
            <StatTile label={<>Per m² <Term k="gfa" /> (A1–A3)</>} value={fmtKg(result.totals.perM2A1A3, 1)} unit="kg CO₂e/m²" hint={project.gfaM2 ? `${project.gfaM2} m² floor area · for comparing buildings` : 'Set the floor area on the project'} />
            <StatTile label={<Term k="d" align="right">Module D (separate)</Term>} value={ent.allStages ? fmtT(result.totals.D) : '🔒'} unit={ent.allStages ? 't CO₂e' : undefined} hint="Recycling credits; never added to the total" />
          </div>

          <CompletenessSummaryPanel s={completeness} href={`${base}?tab=completeness${vq}`} />

          {result.excluded.length > 0 && (
            <Banner>
              <b>{result.excluded.length} of {result.coverage.linesTotal} lines are excluded from the total.</b>{' '}
              These materials have no reliable EPD yet, so their carbon is not counted. Confirm or change the match on the{' '}
              <Link href={`${base}?tab=materials${vq}`} className="underline">Materials tab</Link>.
              <ul className="mt-2 max-h-40 list-disc space-y-0.5 overflow-auto pl-5 text-xs">
                {result.excluded.map((e) => (
                  <li key={e.lineItemId}>row {e.rowIndex} · {e.materialText}: {e.reason}</li>
                ))}
              </ul>
            </Banner>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-xl border bg-white p-4">
              <h2 className="font-medium text-gray-900">By <Term k="stages">life-cycle stage</Term> group</h2>
              <p className="text-xs text-gray-500">When in the building&apos;s life the carbon is released.</p>
              <StageGroupChart data={stageGroupData(result).filter((d) => ent.allStages || d.key === 'product')} />
              <p className="text-xs text-gray-500">
                Coverage: {result.coverage.linesIncluded}/{result.coverage.linesTotal} lines.
                {ent.allStages && <> Declared by every included line: {result.coverage.fullyDeclared.join(', ') || 'none'}. Partly declared: {result.coverage.partiallyDeclared.join(', ') || 'none'}. Undeclared stages are “not declared”, not zero.</>}
              </p>
            </section>
            <section className="rounded-xl border bg-white p-4">
              <h2 className="font-medium text-gray-900">By element type and material (A1–A3, t CO₂e)</h2>
              <p className="text-xs text-gray-500">Left: which parts of the building (walls, slabs…). Right: which materials.</p>
              <div className="mt-2 grid grid-cols-2 gap-4 text-sm">
                <table><tbody>{result.byElementType.map((b) => <tr key={b.key}><td className="py-0.5 text-gray-700">{b.key}</td><td className="text-right tabular-nums">{fmtT(b.a1a3)}</td></tr>)}</tbody></table>
                <table><tbody>{result.byMaterial.map((b) => <tr key={b.key}><td className="py-0.5 text-gray-700">{b.key}</td><td className="text-right tabular-nums">{fmtT(b.a1a3)}</td></tr>)}</tbody></table>
              </div>
            </section>
          </div>

          <section className="rounded-xl border bg-white p-4">
            <h2 className="font-medium text-gray-900">By module (A1–A3 … C4, D separate)</h2>
            <p className="text-xs text-gray-500">
              Every life-cycle module the EPDs declare. Module D (grey) is reported separately and never added to the total.
              {includeBiogenic && ' The biogenic part has its own bar: carbon stored in timber shows as uptake in A1–A3 (below zero) and is released again in C3/C4, so wood does not look better than it is.'}
            </p>
            <ModuleChart data={moduleChartData(result, ent.allStages)} showBiogenic={includeBiogenic} />
            {includeBiogenic && ent.allStages && (result.biogenic.uptakeA1A3 !== 0 || result.biogenic.releaseC3C4 !== 0) && (
              <p className="text-xs text-gray-600">
                Biogenic carbon: A1–A3 uptake {fmtT(result.biogenic.uptakeA1A3)} t, C3/C4 release {fmtT(result.biogenic.releaseC3C4)} t, net {fmtT(result.biogenic.uptakeA1A3 + result.biogenic.releaseC3C4)} t CO₂e.
              </p>
            )}
          </section>

          <section className="rounded-xl border bg-white p-4">
            <h2 className="font-medium text-gray-900">By storey ({ent.allStages ? 'A–C, declared stages' : 'A1–A3'})</h2>
            <p className="text-xs text-gray-500">
              Where in the building the carbon sits. Each material line takes the storey of its IFC elements; a line whose elements span several storeys is split by element volume (area if a volume is missing).
            </p>
            {v.byStorey.length ? (
              <>
                {v.ifcElements.every((e) => e.storeyName === null) && (
                  <p className="mt-2 text-xs text-amber-700">This model was imported before storeys were read, so all of it shows as “No storey in model”. Import the variant again to place carbon on storeys.</p>
                )}
                <StoreyChart {...storeyChartData(v.byStorey)} />
                <table className="mt-2 text-sm">
                  <tbody>
                    {v.byStorey.map((r) => (
                      <tr key={r.key}>
                        <td className="py-0.5 pr-6 text-gray-700">{r.name}{r.elevation !== null && <span className="text-xs text-gray-500"> · {r.elevation} m</span>}</td>
                        <td className="text-right tabular-nums">{fmtT(r.total)} t</td>
                        <td className="pl-4 text-right text-xs text-gray-500">{r.lines} lines</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            ) : (
              <p className="mt-2 text-sm text-gray-600">No IFC model with storeys is attached to this variant, so carbon cannot be placed on storeys.</p>
            )}
          </section>

          <section className="rounded-xl border bg-white">
            <h2 className="px-4 pt-4 font-medium text-gray-900">Top 10 carbon <Term k="hotspot">hotspots</Term> (A1–A3)</h2>
            <p className="px-4 text-xs text-gray-500">The lines that cause the most carbon; the best place to start reducing. Hover a kg value to see how it was calculated.</p>
            <table className="mt-2 min-w-full divide-y">
              <thead className="bg-gray-50"><tr><Th>#</Th><Th>Line</Th><Th><Term k="epd" /></Th><Th className="text-right">Quantity</Th><Th className="text-right">kg CO₂e</Th><Th className="text-right">Share</Th></tr></thead>
              <tbody className="divide-y">
                {result.hotspots.map((h, i) => (
                  <tr key={h.lineItemId}>
                    <Td>{i + 1}</Td>
                    <Td><div className="font-medium">{h.materialText}</div><div className="text-xs text-gray-500">row {h.rowIndex} · {h.description}</div></Td>
                    <Td className="text-xs">{h.epd?.sourceUrl ? <a href={h.epd.sourceUrl} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">{h.epd.productName}</a> : h.epd?.productName}</Td>
                    <Td className="text-right tabular-nums">{fmtKg(h.quantity, 2)} {h.unit}</Td>
                    <Td className="text-right">{a1a3Provenance(h) ? <Provenance value={h.a1a3!} info={withQuantitySource(a1a3Provenance(h), v.data.lineRows.find((x) => x.id === h.lineItemId)?.source)!} /> : fmtKg(h.a1a3)}</Td>
                    <Td className="text-right tabular-nums">{result.totals['A1-A3'] ? `${(((h.a1a3 ?? 0) / result.totals['A1-A3']) * 100).toFixed(1)}%` : '–'}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}

      {tab === 'model' &&
        (v.isLatest ? (
          <LazyModelViewer
            variantId={variant.id}
            hasModel={!!v.modelFilename}
            elements={heat?.elements ?? []}
            notInModel={heat?.notInModel ?? { lines: 0, a1a3: 0, ac: 0 }}
            allStages={ent.allStages}
            includeBiogenic={includeBiogenic}
          />
        ) : (
          <p className="rounded-xl border bg-white p-6 text-sm text-gray-500">The 3D model is kept for the latest version only. The IFC elements of this version are listed on the IFC elements tab.</p>
        ))}

      {tab === 'completeness' && (
        <div className="space-y-4">
          <CompletenessSummaryPanel s={completeness} />
          <CompletenessIssues assessment={assessment} variantId={variant.id} materialsHref={`${base}?tab=materials${vq}`} readOnly={!v.isLatest} />
        </div>
      )}

      {tab === 'materials' && <MaterialsTable rows={rows} variantId={variant.id} readOnly={!v.isLatest} />}

      {tab === 'ifc' && (
        <section className="overflow-x-auto rounded-xl border bg-white">
          {v.ifcElements.length === 0 ? (
            <p className="p-6 text-sm text-gray-500">No IFC elements for this variant.</p>
          ) : (
            <table className="min-w-full divide-y">
              <thead className="bg-gray-50"><tr><Th>GlobalId</Th><Th>Type</Th><Th>Tag / name</Th><Th>Materials</Th><Th className="text-right">Volume m³</Th><Th className="text-right">Area m²</Th><Th>Linked line</Th></tr></thead>
              <tbody className="divide-y">
                {v.ifcElements.map((e) => (
                  <tr key={e.id}>
                    <Td className="font-mono text-xs">{e.globalId}</Td>
                    <Td>{e.ifcType}</Td>
                    <Td>{e.tag} <span className="text-xs text-gray-500">{e.name}</span></Td>
                    <Td className="text-xs">{e.materialNames.join(', ') || '–'}</Td>
                    <Td className="text-right tabular-nums">{fmtKg(e.volumeM3, 3)}</Td>
                    <Td className="text-right tabular-nums">{fmtKg(e.areaM2, 2)}</Td>
                    <Td className="text-xs">{e.lineItemId ? <>{lineName.get(e.lineItemId)} <span className="text-gray-400">({e.linkMethod === 'global_id' ? 'GlobalId' : 'material'})</span></> : <span className="text-gray-400">unlinked</span>}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="p-3 text-xs text-gray-500">Each element links to its line items by GlobalId (the bill of quantities lists one row per layer). Quantities used in the calculation come from the bill of quantities.</p>
        </section>
      )}

      {!v.isLatest && (tab === 'optimize' || tab === 'receipt' || tab === 'assistant') && (
        <p className="rounded-xl border bg-white p-6 text-sm text-gray-500">Available for the latest version only.</p>
      )}

      {v.isLatest && tab === 'optimize' &&
        (ent.optimizer ? (
          <OptimizePanel variantId={variant.id} projectId={project.id} ready={variant.status === 'ready'} />
        ) : (
          <Locked feature="The optimizer">It proposes material swaps from Quarry to cut CO₂e by a target percentage.</Locked>
        ))}

      {v.isLatest && tab === 'assistant' && <AssistantPanel variantId={variant.id} projectId={project.id} canApply={ent.optimizer} />}

      {v.isLatest && tab === 'receipt' && (
        <ReceiptPanel
          variantId={variant.id}
          ready={variant.status === 'ready'}
          signed={ent.signedReceipts}
          hasModel={!!v.modelFilename}
          receipts={v.receipts.map((r) => ({ id: r.id, sha256: r.sha256, signed: !!r.hmac, createdAt: r.createdAt.toISOString(), verifyPaid: r.verifyPaid }))}
        />
      )}
    </main>
  );
}
