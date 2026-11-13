'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';

/** Re-import the variant's files as a new model version (older versions stay as they are). */
export function NewVersionForm({ variantId, projectId }: { variantId: number; projectId: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/variants/${variantId}/versions`, { method: 'POST', body: new FormData(e.currentTarget) });
    const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    setBusy(false);
    if (!res.ok) return setError(body.error ?? 'Upload failed');
    // Matching of the new version runs on the project page.
    router.push(`/projects/${projectId}`);
  }

  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        Upload new version
      </Button>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-2 rounded-xl border bg-white p-4 text-sm">
      <p className="text-gray-600">Upload revised files. They become a new version; earlier versions and their results are kept and stay viewable.</p>
      <label className="block">
        <span className="text-gray-700">Bill of quantities (.xlsx, required)</span>
        <input name="boq" type="file" accept=".xlsx,.xls" required className="mt-1 block text-xs" />
      </label>
      <label className="block">
        <span className="text-gray-700">IFC model (.ifc, optional)</span>
        <input name="ifc" type="file" accept=".ifc" className="mt-1 block text-xs" />
      </label>
      <label className="block">
        <span className="text-gray-700">Note (optional)</span>
        <input name="note" type="text" maxLength={500} placeholder="e.g. revision after structural review" className="mt-1 block w-full rounded border px-2 py-1" />
      </label>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={busy}>{busy ? 'Uploading…' : 'Create version'}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
        {error && <span className="text-red-600">{error}</span>}
      </div>
    </form>
  );
}
