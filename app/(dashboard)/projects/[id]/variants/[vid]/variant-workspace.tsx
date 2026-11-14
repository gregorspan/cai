import Link from 'next/link';
import { currentQualityFlags, todayIso } from '@/lib/epd/quality';
import { fmtKg, fmtT } from '@/lib/format';
import { moduleChartData, pageTeam, stageGroupData, storeyChartData, variantView } from '@/lib/views';
import { ModuleChart, StageGroupChart, StoreyChart } from '@/components/carbon/charts';
import { BiogenicToggle } from '@/components/carbon/biogenic-toggle';
import { getIncludeBiogenic } from '@/lib/prefs';
import { Banner, BarList, Details, Locked, StatTile, StatusChip, Td, Th } from '@/components/carbon/ui';
import { Download, TriangleAlert } from 'lucide-react';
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

const TABS = [
  ['overview', 'Overview', 'How much carbon this design causes and where it comes from.'],
  ['materials', 'Materials', 'Every material line with its matched EPD (verified product data). Check and correct matches here.'],
  ['completeness', 'Missing data', 'What is missing or unreliable, ranked by how much it could change the result.'],
  ['optimize', 'Reduce', 'Lower-carbon alternatives for the biggest sources.'],
  ['model', '3D', 'The building in 3D, coloured by carbon. Click an element to see where its number comes from.'],
  ['assistant', 'Ask', 'Ask questions about this variant; every number in an answer links to its source.'],
  ['receipt', 'Receipt', 'A file that proves how every number was calculated, so others can check it.'],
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

/**
 * Everything about one variant (overview, materials, missing data, reduce, 3D, ask, receipt).
 * Rendered on its own page and inline on the project page.
 * `base` is the href prefix the tab links extend, ending in `?` or `&`.
 */
export async function VariantWorkspace({
  projectId,
  variantId,
  tab: requestedTab,
  versionNumber,
  base,
  embedded = false,
  title,
}: {
  projectId: number;
  variantId: number;
  tab?: string;
  versionNumber?: number | null;
  base: string;
  embedded?: boolean;
  /** Replaces the variant name heading, e.g. with a variant picker on the project page. */
  title?: React.ReactNode;
}) {
  // The IFC element list now lives under the 3D tab; keep old ?tab=ifc links working.
  const tab = requestedTab === 'ifc' ? 'model' : (requestedTab ?? 'overview');
  const { teamId, ent } = await pageTeam();
  const includeBiogenic = await getIncludeBiogenic();
  const v = await variantView(teamId, projectId, variantId, ent.allStages, versionNumber ?? null, includeBiogenic);
  const { result, variant, project } = v;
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

  // Per-element carbon for the 3D heatmap (#9): counted lines split over their elements (lib/heatmap).
  const heat = tab === 'model' && v.isLatest ? attributeToElements(result.lines, v.data.lineRows, v.ifcElements) : null;

  const lineName = new Map(result.lines.map((l) => [l.lineItemId, `${l.materialText} · ${l.description}`]));

  const Heading = embedded ? 'h2' : 'h1';
  return (
    <div className="space-y-6">
      <div>
        {!embedded && <Link href={`/projects/${project.id}`} className="text-sm text-gray-500 hover:underline">← {project.name}</Link>}
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {title ?? <Heading
              className={cn('font-semibold text-gray-900', embedded ? 'text-xl' : 'text-2xl')}
              title={`${v.version ? v.version.sourceFileName : `${variant.boqFilename}${variant.ifcFilename ? ` + ${variant.ifcFilename}` : ''}`} · calc ${result.calcVersion}`}
            >
              {variant.name}
            </Heading>}
            {variant.status !== 'ready' && <StatusChip status={variant.status} />}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {v.versions.length > 1 &&
              [...v.versions].reverse().map((ver) => {
                const current = ver.id === v.version?.id;
                const href = ver.versionNumber === latestNumber ? `${base}tab=${tab}` : `${base}tab=${tab}&v=${ver.versionNumber}`;
                return (
                  <Link
                    key={ver.id}
                    href={href}
                    scroll={false}
                    title={[`Imported ${ver.createdAt.toISOString().slice(0, 16).replace('T', ' ')}`, ver.sourceFileName, ver.note].filter(Boolean).join('\n')}
                    className={cn('rounded-full border px-2 py-0.5', current ? 'border-gray-900 bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-50')}
                  >
                    v{ver.versionNumber}{ver.versionNumber === latestNumber ? ' (latest)' : ''}
                  </Link>
                );
              })}
            {v.isLatest && <NewVersionForm variantId={variant.id} projectId={project.id} />}
            {v.isLatest && variant.status === 'ready' &&
              (ent.reportExport ? (
                <>
                  <a href={`/api/variants/${variant.id}/report?format=pdf`} download title="EPBD-style report along EN 15978 and Level(s) 1.2" className="inline-flex h-8 items-center gap-1 rounded-md border bg-white px-3 text-sm font-medium text-gray-800 hover:bg-gray-50">
                    <Download className="h-3.5 w-3.5" /> PDF
                  </a>
                  <a href={`/api/variants/${variant.id}/report?format=xlsx`} download title="EPBD-style report as a spreadsheet" className="inline-flex h-8 items-center gap-1 rounded-md border bg-white px-3 text-sm font-medium text-gray-800 hover:bg-gray-50">
                    <Download className="h-3.5 w-3.5" /> XLSX
                  </a>
                </>
              ) : (
                <Link href="/pricing" className="rounded-md border border-dashed px-3 py-1.5 text-sm text-gray-500 hover:bg-gray-50">🔒 Report export</Link>
              ))}
          </div>
        </div>
      </div>

      {!v.isLatest && v.version && (
        <Banner tone="blue">
          You are viewing version {v.version.versionNumber} of {latestNumber} (imported {v.version.createdAt.toISOString().slice(0, 10)}{v.version.note ? `, “${v.version.note}”` : ''}). Older versions are read-only.{' '}
          <Link href={`${base}tab=${tab}`} className="underline">Open the latest version.</Link>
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

      <nav className="flex gap-1 overflow-x-auto border-b">
        {TABS.map(([key, label]) => (
          <Link key={key} href={`${base}tab=${key}${vq}`} scroll={false} className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm', tab === key ? 'border-gray-900 font-medium text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-800')}>
            {label}
          </Link>
        ))}
      </nav>
      {tabInfo && (
        <div className="-mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-gray-600">{tabInfo}</p>
          {tab === 'overview' && <BiogenicToggle on={includeBiogenic} />}
        </div>
      )}

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label={<>Product stage <Term k="a1a3" /></>} value={fmtT(result.totals['A1-A3'])} unit="t CO₂e" hint="Making the materials" />
            <StatTile label={<Term k="ac">Whole life (A–C)</Term>} value={ent.allStages ? fmtT(result.totals['A-C_declared']) : '🔒'} unit={ent.allStages ? 't CO₂e' : undefined} hint={ent.allStages ? 'As far as the EPDs declare it' : 'Studio plan'} />
            <StatTile label={<>Per m² <Term k="gfa" /></>} value={fmtKg(result.totals.perM2A1A3, 0)} unit="kg CO₂e/m²" hint={project.gfaM2 ? `A1–A3 over ${project.gfaM2} m²` : 'Set the floor area on the project'} />
            <StatTile label={<Term k="d" align="right">Module D</Term>} value={ent.allStages ? fmtT(result.totals.D) : '🔒'} unit={ent.allStages ? 't CO₂e' : undefined} hint="Recycling credits, never added" />
          </div>

          {!completeness.complete && (
            <Link
              href={`${base}tab=completeness${vq}`}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 hover:border-amber-300"
            >
              <span className="flex items-start gap-2">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>
                  <b>The total is incomplete.</b>{' '}
                  {result.excluded.length > 0
                    ? <>{result.excluded.length} of {result.coverage.linesTotal} material lines are not counted yet.</>
                    : <>{completeness.incompleteReasons[0]}.</>}
                  {completeness.byPriority.high > 0 && <> {completeness.byPriority.high} important gap{completeness.byPriority.high === 1 ? '' : 's'} to fix.</>}
                </span>
              </span>
              <span className="whitespace-nowrap font-medium">Review missing data →</span>
            </Link>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-xl border bg-white p-4">
              <h2 className="font-medium text-gray-900">By <Term k="stages">life-cycle stage</Term></h2>
              <StageGroupChart data={stageGroupData(result).filter((d) => ent.allStages || d.key === 'product')} />
            </section>
            <section className="rounded-xl border bg-white p-4">
              <h2 className="font-medium text-gray-900">Biggest materials <span className="text-sm font-normal text-gray-500">(A1–A3)</span></h2>
              <BarList rows={result.byMaterial.slice(0, 8).map((b) => ({ key: b.key, value: b.a1a3 ?? 0 }))} total={total ?? 0} />
            </section>
          </div>

          <section className="rounded-xl border bg-white">
            <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4">
              <h2 className="font-medium text-gray-900">Top 5 <Term k="hotspot">hotspots</Term></h2>
              <Link href={`${base}tab=materials${vq}`} className="text-sm text-blue-700 hover:underline">All materials →</Link>
            </div>
            <p className="px-4 text-xs text-gray-500">The best place to start reducing. Hover a value to see how it was calculated.</p>
            <div className="mt-2 overflow-x-auto">
            <table className="min-w-full divide-y">
              <thead className="bg-gray-50"><tr><Th>Material</Th><Th><Term k="epd" /></Th><Th className="text-right">Quantity</Th><Th className="text-right">kg CO₂e</Th><Th className="text-right">Share</Th></tr></thead>
              <tbody className="divide-y">
                {result.hotspots.slice(0, 5).map((h) => (
                  <tr key={h.lineItemId}>
                    <Td><div className="font-medium">{h.materialText}</div><div className="text-xs text-gray-500">{h.description}</div></Td>
                    <Td className="max-w-xs truncate text-xs">{h.epd?.sourceUrl ? <a href={h.epd.sourceUrl} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">{h.epd.productName}</a> : h.epd?.productName}</Td>
                    <Td className="text-right tabular-nums">{fmtKg(h.quantity, 2)} {h.unit}</Td>
                    <Td className="text-right">{a1a3Provenance(h) ? <Provenance value={h.a1a3!} info={withQuantitySource(a1a3Provenance(h), v.data.lineRows.find((x) => x.id === h.lineItemId)?.source)!} /> : fmtKg(h.a1a3)}</Td>
                    <Td className="text-right tabular-nums">{total ? `${(((h.a1a3 ?? 0) / total) * 100).toFixed(0)}%` : '–'}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </section>

          <Details summary="More breakdowns: by module, building part and storey">
            <div className="space-y-8">
              <div>
                <h3 className="text-sm font-medium text-gray-900">By module (A1–A3 … C4, D separate)</h3>
                <p className="text-xs text-gray-500">
                  Module D (grey) is never added to the total.
                  {includeBiogenic && ' Carbon stored in timber shows as uptake in A1–A3 (below zero) and is released again in C3/C4.'}
                </p>
                <ModuleChart data={moduleChartData(result, ent.allStages)} showBiogenic={includeBiogenic} />
                {includeBiogenic && ent.allStages && (result.biogenic.uptakeA1A3 !== 0 || result.biogenic.releaseC3C4 !== 0) && (
                  <p className="text-xs text-gray-600">
                    Biogenic carbon: A1–A3 uptake {fmtT(result.biogenic.uptakeA1A3)} t, C3/C4 release {fmtT(result.biogenic.releaseC3C4)} t, net {fmtT(result.biogenic.uptakeA1A3 + result.biogenic.releaseC3C4)} t CO₂e.
                  </p>
                )}
              </div>
              <div>
                <h3 className="text-sm font-medium text-gray-900">By building part (A1–A3)</h3>
                <BarList rows={result.byElementType.map((b) => ({ key: b.key, value: b.a1a3 ?? 0 }))} total={total ?? 0} />
              </div>
              <div>
                <h3 className="text-sm font-medium text-gray-900">By storey ({ent.allStages ? 'A–C' : 'A1–A3'})</h3>
                {v.byStorey.length ? (
                  <>
                    {v.ifcElements.every((e) => e.storeyName === null) && (
                      <p className="mt-1 text-xs text-amber-700">This model was imported before storeys were read. Import the variant again to place carbon on storeys.</p>
                    )}
                    <StoreyChart {...storeyChartData(v.byStorey)} />
                  </>
                ) : (
                  <p className="mt-1 text-sm text-gray-600">No IFC model with storeys is attached to this variant.</p>
                )}
              </div>
              <p className="text-xs text-gray-500">
                {result.coverage.linesIncluded}/{result.coverage.linesTotal} lines counted.
                {ent.allStages && <> Stages declared by every counted line: {result.coverage.fullyDeclared.join(', ') || 'none'}; partly declared: {result.coverage.partiallyDeclared.join(', ') || 'none'}. Undeclared stages are “not declared”, not zero.</>}
                {' '}{includeBiogenic ? 'Values are GWP-total (biogenic carbon included).' : 'Biogenic carbon excluded where the EPD declares the split.'}
                {result.biogenic.linesWithoutSplit > 0 && <> {result.biogenic.linesWithoutSplit} lines have no biogenic split and use GWP-total either way.</>}
              </p>
            </div>
          </Details>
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
          <p className="rounded-xl border bg-white p-6 text-sm text-gray-500">The 3D model is kept for the latest version only. The IFC elements of this version are listed below.</p>
        ))}
      {tab === 'model' && (
        <Details summary={`IFC elements (${v.ifcElements.length})`}>
          <div className="-mx-4 -my-4 overflow-x-auto">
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
        </div>
        </Details>
      )}

      {tab === 'completeness' && (
        <div className="space-y-4">
          <CompletenessSummaryPanel s={completeness} />
          <CompletenessIssues assessment={assessment} variantId={variant.id} materialsHref={`${base}tab=materials${vq}`} readOnly={!v.isLatest} />
        </div>
      )}

      {tab === 'materials' && <MaterialsTable rows={rows} variantId={variant.id} readOnly={!v.isLatest} />}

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
    </div>
  );
}
