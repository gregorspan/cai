'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function ProjectSettings({ projectId, gfa }: { projectId: number; gfa: number | null }) {
  const router = useRouter();
  const [value, setValue] = useState(gfa?.toString() ?? '');
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    await fetch(`/api/projects/${projectId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ gfa_m2: value ? Number(value) : null }),
    });
    setBusy(false);
    router.refresh();
  }
  return (
    <form onSubmit={save} className="flex items-center gap-2">
      <label htmlFor="gfa" className="text-sm text-gray-600">GFA m²</label>
      <Input id="gfa" type="number" min="0" step="any" value={value} onChange={(e) => setValue(e.target.value)} className="w-28" />
      <Button size="sm" type="submit" variant="outline" disabled={busy}>Save</Button>
    </form>
  );
}
