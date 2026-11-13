'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Locked } from '@/components/carbon/ui';

export function NewProjectForm({ canCreate }: { canCreate: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!canCreate) return <Locked feature="More than one project">The Free plan includes one project.</Locked>;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const f = new FormData(e.currentTarget);
    const gfa = String(f.get('gfa') ?? '').trim();
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: f.get('name'), building_type: f.get('type') || null, gfa_m2: gfa ? Number(gfa) : null }),
    });
    const body = await res.json();
    setBusy(false);
    if (!res.ok) return setError(body.error ?? 'Could not create project');
    router.push(`/projects/${body.id}`);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-xl border bg-white p-4">
      <h2 className="font-medium text-gray-900">New project</h2>
      <p className="text-xs text-gray-500">One project = one building. You add the design options (variants) on the next page.</p>
      <div>
        <Label htmlFor="name">Name</Label>
        <Input id="name" name="name" required maxLength={200} placeholder="Stavba M" />
      </div>
      <div>
        <Label htmlFor="type">Building type</Label>
        <Input id="type" name="type" maxLength={100} placeholder="Residential" />
      </div>
      <div>
        <Label htmlFor="gfa">Gross floor area, GFA (m²)</Label>
        <Input id="gfa" name="gfa" type="number" min="0" step="any" placeholder="optional" aria-describedby="gfa-help" />
        <p id="gfa-help" className="mt-1 text-xs text-gray-500">Total floor area of all storeys. Needed to show results per m²; you can add it later.</p>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <Button type="submit" disabled={busy} className="w-full">{busy ? 'Creating…' : 'Create project'}</Button>
    </form>
  );
}
