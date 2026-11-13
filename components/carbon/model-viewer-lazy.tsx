'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Box, Loader2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { ModelViewerProps } from './model-viewer';

/** three.js and the viewer load only on the client, and only when the 3D tab is opened. */
const ModelViewer = dynamic(() => import('./model-viewer').then((m) => m.ModelViewer), {
  ssr: false,
  loading: () => (
    <div className="flex h-[520px] items-center justify-center rounded-xl border bg-[#f7f7f5] text-sm text-gray-500" role="status">
      <Loader2 className="mr-2 h-4 w-4 animate-spin" />Loading 3D viewer…
    </div>
  ),
});

export function LazyModelViewer({ hasModel, ...props }: ModelViewerProps & { hasModel: boolean }) {
  if (!hasModel) return <AttachModel variantId={props.variantId} />;
  return <ModelViewer {...props} />;
}

/** Shown when a variant was imported without a model: attach one afterwards. */
function AttachModel({ variantId }: { variantId: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/variants/${variantId}/model`, { method: 'POST', body: new FormData(e.currentTarget) });
    const body = await res.json();
    setBusy(false);
    if (!res.ok) return setError(body.error ?? 'Upload failed');
    router.refresh();
  }
  return (
    <form onSubmit={onSubmit} className="rounded-xl border border-dashed bg-white p-8 text-center">
      <Box className="mx-auto h-6 w-6 text-gray-400" />
      <p className="mt-2 font-medium text-gray-900">No 3D model for this variant yet</p>
      <p className="mt-1 text-sm text-gray-600">Upload the IFC file exported from Revit, ArchiCAD etc. to see the building in 3D, coloured by carbon. Your quantities do not change.</p>
      <div className="mx-auto mt-4 flex max-w-md items-center gap-2">
        <Input type="file" name="ifc" accept=".ifc" required aria-label="IFC model" />
        <Button type="submit" disabled={busy}><Upload className="mr-1 h-4 w-4" />{busy ? 'Uploading…' : 'Upload'}</Button>
      </div>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </form>
  );
}
