'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Box, CheckCircle2, FileSpreadsheet, Loader2, Sparkles, Trash2, UploadCloud } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { planVariants } from '@/lib/import/pairing';
import { cn } from '@/lib/utils';

type Row = { key: string; name: string; boq: File; ifc: File | null; state: 'idle' | 'uploading' | 'done' | 'error'; error?: string };

const SAMPLES = [
  ['popis_Stavba_M_A_beton.xlsx', 'Stavba_M_A_beton.ifc', 'A – concrete'],
  ['popis_Stavba_M_B_opeka.xlsx', 'Stavba_M_B_opeka.ifc', 'B – brick'],
  ['popis_Stavba_M_C_les.xlsx', 'Stavba_M_C_les.ifc', 'C – timber'],
] as const;

async function sampleFile(name: string) {
  const res = await fetch(`/samples/${name}`);
  if (!res.ok) throw new Error(`Sample ${name} not found`);
  return new File([await res.blob()], name);
}

/** `bare`: no card frame or heading, for use inside a collapsible section that already has one. */
export function AddVariantForm({ projectId, remaining, bare = false }: { projectId: number; remaining: number; bare?: boolean }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [upgrade, setUpgrade] = useState(false);

  function addFiles(files: File[], names?: Record<string, string>) {
    setError(null);
    const all = [...rows.filter((r) => r.state !== 'done').flatMap((r) => (r.ifc ? [r.boq, r.ifc] : [r.boq])), ...files];
    const plan = planVariants(all);
    const keep = new Map(rows.map((r) => [r.boq, r.name]));
    setRows(
      plan.variants.map((v) => ({
        key: `${v.boq.name}-${v.boq.size}-${v.boq.lastModified}`,
        name: keep.get(v.boq) ?? names?.[v.boq.name] ?? v.name,
        boq: v.boq,
        ifc: v.ifc,
        state: 'idle',
      }))
    );
    setNotes([
      ...plan.unpairedIfc.map((f) => `${f.name}: no matching Excel file. Every variant needs a bill of quantities; add the .xlsx with a similar name.`),
      ...plan.ignored.map((f) => `${f.name}: ignored (only .xlsx and .ifc files are used).`),
    ]);
  }

  async function useSamples() {
    setBusy(true);
    try {
      const files = await Promise.all(SAMPLES.slice(0, Math.max(1, remaining)).flatMap(([b, i]) => [sampleFile(b), sampleFile(i)]));
      addFiles(files, Object.fromEntries(SAMPLES.map(([b, , n]) => [b, n])));
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  async function importAll() {
    setBusy(true);
    setError(null);
    let ok = 0;
    for (const r of rows) {
      if (r.state === 'done') continue;
      setRows((cur) => cur.map((x) => (x.key === r.key ? { ...x, state: 'uploading' } : x)));
      const fd = new FormData();
      fd.set('name', r.name);
      fd.set('boq', r.boq);
      if (r.ifc) fd.set('ifc', r.ifc);
      const res = await fetch(`/api/projects/${projectId}/variants`, { method: 'POST', body: fd });
      const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
      if (!res.ok) {
        setRows((cur) => cur.map((x) => (x.key === r.key ? { ...x, state: 'error', error: body.error ?? 'Upload failed' } : x)));
        if (body.upgrade) {
          setUpgrade(true);
          setError(body.error);
          break;
        }
        continue;
      }
      ok++;
      setRows((cur) => cur.map((x) => (x.key === r.key ? { ...x, state: 'done' } : x)));
    }
    setBusy(false);
    if (ok) {
      setRows((cur) => cur.filter((x) => x.state !== 'done'));
      router.refresh();
    }
  }

  const pending = rows.filter((r) => r.state !== 'done');

  return (
    <section className={cn('space-y-4', !bare && 'rounded-xl border bg-white p-4')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {!bare && <h2 className="text-lg font-medium text-gray-900">Add variants</h2>}
          <p className="text-sm text-gray-600">
            Drop the Excel bill of quantities for each design option, plus its IFC model if you have one. Files with similar names are paired automatically.
          </p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={useSamples} disabled={busy}>
            <Sparkles className="mr-1 h-4 w-4" />Try with sample files
          </Button>
        </div>
      </div>

      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          addFiles([...e.dataTransfer.files]);
        }}
        className={cn(
          'flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition',
          drag ? 'border-[#2a78d6] bg-blue-50' : 'border-gray-200 hover:border-gray-400 hover:bg-gray-50'
        )}
      >
        <UploadCloud className="h-8 w-8 text-gray-400" />
        <p className="mt-2 font-medium text-gray-900">Drop files here or click to choose</p>
        <p className="mt-1 text-xs text-gray-500">
          <b>Bill of quantities</b> (.xlsx, required): materials with quantities in m³, m² or kg · <b>IFC model</b> (.ifc, optional): for the 3D view
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".xlsx,.xls,.ifc"
          className="hidden"
          onChange={(e) => {
            addFiles([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </div>

      {notes.length > 0 && (
        <ul className="space-y-0.5 text-xs text-amber-800">
          {notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}

      {pending.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-gray-900">Ready to import ({pending.length})</h3>
          <ul className="divide-y rounded-lg border">
            {pending.map((r) => (
              <li key={r.key} className="grid items-center gap-3 px-3 py-2 md:grid-cols-[minmax(0,220px)_1fr_auto]">
                <Input
                  value={r.name}
                  maxLength={200}
                  aria-label="Variant name"
                  disabled={busy}
                  onChange={(e) => setRows((cur) => cur.map((x) => (x.key === r.key ? { ...x, name: e.target.value } : x)))}
                />
                <div className="min-w-0 space-y-0.5 text-xs">
                  <div className="flex items-center gap-1 truncate text-gray-700"><FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-green-700" />{r.boq.name}</div>
                  <div className={cn('flex items-center gap-1 truncate', r.ifc ? 'text-gray-700' : 'text-gray-400')}>
                    <Box className="h-3.5 w-3.5 shrink-0 text-[#2a78d6]" />{r.ifc ? r.ifc.name : 'no 3D model (optional)'}
                  </div>
                  {r.error && <div className="text-red-600">{r.error}</div>}
                </div>
                <div className="flex items-center justify-end">
                  {r.state === 'uploading' ? (
                    <Loader2 className="h-4 w-4 animate-spin text-gray-500" aria-label="Uploading" />
                  ) : r.state === 'done' ? (
                    <CheckCircle2 className="h-4 w-4 text-green-600" aria-label="Imported" />
                  ) : (
                    <button type="button" onClick={() => setRows((cur) => cur.filter((x) => x.key !== r.key))} disabled={busy} aria-label={`Remove ${r.name}`} className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3">
            <Button onClick={importAll} disabled={busy || pending.some((r) => !r.name.trim())}>
              {busy ? 'Importing…' : `Import ${pending.length} variant${pending.length === 1 ? '' : 's'}`}
            </Button>
            <span className="text-xs text-gray-500">After the import the app finds verified carbon data (an EPD) for each material; this takes about a minute.</span>
          </div>
        </div>
      )}

      {error && (
        <p className="text-sm text-red-600">
          {error} {upgrade && <a href="/pricing" className="underline">Upgrade</a>}
        </p>
      )}

      <details id="samples" className="text-xs text-gray-600">
        <summary className="cursor-pointer text-gray-700">Not sure what the files should look like? Download the sample files</summary>
        <ul className="mt-2 grid gap-1 sm:grid-cols-3">
          {SAMPLES.map(([b, i, n]) => (
            <li key={b}>
              <b>{n}:</b> <a className="text-blue-700 underline" href={`/samples/${b}`} download>Excel</a> · <a className="text-blue-700 underline" href={`/samples/${i}`} download>IFC</a>
            </li>
          ))}
        </ul>
        <p className="mt-1">The Excel has one row per material layer with its volume (m³), area (m²) or mass (kg). Other layouts are detected automatically.</p>
      </details>
    </section>
  );
}
