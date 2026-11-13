import Link from 'next/link';
import { pageTeam } from '@/lib/views';
import { epdVersionHistory, libraryEpds } from '@/lib/epd/library';
import { qualityWarnings } from '@/lib/epd/quality';
import { Badge } from '@/components/carbon/ui';

export const dynamic = 'force-dynamic';

const SOURCE_LABEL: Record<string, string> = { quarry: 'Quarry', soda4lca: 'soda4LCA', pdf: 'PDF upload', fallback: 'Fallback' };
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '–');

function Validity({ validUntil, days }: { validUntil: string | null; days: number | null }) {
  if (days === null) return <Badge tone="gray" title="The EPD states no validity date">no date</Badge>;
  if (days < 0) return <Badge tone="red" title={`Expired on ${validUntil}`}>expired {validUntil}</Badge>;
  if (days < 180) return <Badge tone="amber" title={`Valid until ${validUntil}`}>until {validUntil}</Badge>;
  return <Badge tone="green" title={`Valid until ${validUntil}`}>until {validUntil}</Badge>;
}

export default async function EpdLibraryPage({ searchParams }: { searchParams: Promise<{ q?: string; expired?: string; epd?: string }> }) {
  const sp = await searchParams;
  const { teamId } = await pageTeam();
  const rows = await libraryEpds(teamId, { q: sp.q, expiredOnly: sp.expired === '1' });
  const selectedId = Number(sp.epd);
  const selected = Number.isInteger(selectedId) ? rows.find((r) => r.id === selectedId) : undefined;
  const history = selected ? await epdVersionHistory(selected.id) : [];
  const keep = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.expired ? { expired: sp.expired } : {}), ...extra });
    return `/epds?${p}`;
  };

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8">
      <h1 className="text-2xl font-semibold text-gray-900">EPD library</h1>
      <p className="mt-1 text-sm text-gray-600">
        Every EPD the app has fetched, kept independent of projects. Each one records where it came from and when; when the registry
        publishes changed data, a new dataset version is added and the old one is kept, so earlier results stay traceable.
      </p>
      <form className="mt-4 flex flex-wrap items-center gap-3" action="/epds">
        <input
          name="q"
          defaultValue={sp.q ?? ''}
          placeholder="Search product, manufacturer, scheme, EPD number…"
          className="w-80 rounded-md border px-3 py-1.5 text-sm"
        />
        <label className="flex items-center gap-1 text-sm text-gray-700">
          <input type="checkbox" name="expired" value="1" defaultChecked={sp.expired === '1'} /> Expired only
        </label>
        <button type="submit" className="rounded-full bg-gray-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-gray-700">Search</button>
        <span className="text-xs text-gray-500">{rows.length} EPD(s)</span>
      </form>

      {selected && (
        <section className="mt-6 rounded-xl border bg-white p-4">
          <div className="flex items-start justify-between">
            <div>
              <div className="font-medium text-gray-900">{selected.productName}</div>
              <div className="text-xs text-gray-500">
                {SOURCE_LABEL[selected.source] ?? selected.source} · {selected.externalId}
                {selected.sourceUrl && (
                  <>
                    {' · '}
                    <a href={selected.sourceUrl} target="_blank" rel="noreferrer" className="underline">source</a>
                  </>
                )}
              </div>
            </div>
            <Link href={keep({})} className="text-xs text-gray-500 hover:underline">close</Link>
          </div>
          <table className="mt-3 w-full text-left text-xs">
            <thead className="text-gray-500">
              <tr><th className="py-1">Version</th><th>Retrieved</th><th>Valid until</th><th>Content hash</th><th>Raw</th></tr>
            </thead>
            <tbody>
              {history.map((v) => (
                <tr key={v.versionNumber} className="border-t">
                  <td className="py-1">v{v.versionNumber}{v.versionNumber === selected.versionNumber ? ' (current)' : ''}</td>
                  <td>{day(v.retrievedAt)}</td>
                  <td>{v.validUntil ?? '–'}</td>
                  <td className="font-mono" title={v.contentHash ?? 'not computed yet (cached before versioning; filled in by the next refresh)'}>
                    {v.contentHash ? v.contentHash.slice(0, 12) : '–'}
                  </td>
                  <td>{v.rawFormat.toUpperCase()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-gray-500">Last checked against the registry: {day(selected.checkedAt)}.</p>
        </section>
      )}

      <div className="mt-6 overflow-x-auto rounded-xl border bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-gray-50 text-xs text-gray-500">
            <tr>
              <th className="px-3 py-2">Product</th>
              <th className="px-3 py-2">Registry</th>
              <th className="px-3 py-2">Scheme</th>
              <th className="px-3 py-2">Standard</th>
              <th className="px-3 py-2">Validity</th>
              <th className="px-3 py-2">Version</th>
              <th className="px-3 py-2">Retrieved</th>
              <th className="px-3 py-2">Data quality</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-gray-500">No cached EPDs match.</td></tr>
            )}
            {rows.map((r) => (
              <tr key={r.id} className="border-t align-top">
                <td className="px-3 py-2">
                  <div className="font-medium text-gray-900">{r.productName}</div>
                  <div className="text-xs text-gray-500">
                    {r.manufacturer ?? 'unknown manufacturer'}
                    {r.manufacturerCountry ? ` · ${r.manufacturerCountry}` : ''}
                    {r.documentCode ? ` · ${r.documentCode}` : ''}
                  </div>
                </td>
                <td className="px-3 py-2 text-xs">{SOURCE_LABEL[r.source] ?? r.source}{r.teamId !== null ? ' (your team)' : ''}</td>
                <td className="px-3 py-2 text-xs">{r.scheme ?? '–'}</td>
                <td className="px-3 py-2 text-xs">{r.standard ?? '–'}</td>
                <td className="px-3 py-2"><Validity validUntil={r.validUntil} days={r.daysValid} /></td>
                <td className="px-3 py-2 text-xs">
                  <Link href={keep({ epd: String(r.id) })} className="underline">
                    v{r.versionNumber}{r.versions > 1 ? ` of ${r.versions}` : ''}
                  </Link>
                </td>
                <td className="px-3 py-2 text-xs">{day(r.fetchedAt)}</td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-1">
                    {qualityWarnings(r.qualityFlags).filter((f) => f !== 'expired').map((f) => (
                      <Badge key={f} tone="amber">{f.replace(/_/g, ' ')}</Badge>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
