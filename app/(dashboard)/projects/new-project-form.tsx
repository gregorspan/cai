'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Locked } from '@/components/carbon/ui';

const BUILDING_TYPES = ['Residential', 'Office', 'Retail', 'Education', 'Healthcare', 'Industrial', 'Mixed use'];

function Optional() {
  return <span className="text-xs font-normal text-gray-400">Optional</span>;
}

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
    <form onSubmit={onSubmit} className="h-fit rounded-xl border bg-white shadow-sm">
      <div className="flex items-start gap-3 border-b px-5 py-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-700">
          <Building2 className="h-4 w-4" aria-hidden />
        </div>
        <div>
          <h2 className="font-semibold text-gray-900">New project</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-gray-500">One project is one building. You add design options (variants) next.</p>
        </div>
      </div>

      <div className="space-y-4 px-5 py-4">
        <div className="space-y-1.5">
          <Label htmlFor="name">Name</Label>
          <Input id="name" name="name" required maxLength={200} placeholder="e.g. Stavba M" autoComplete="off" />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="type" className="justify-between">
            Building type <Optional />
          </Label>
          <Input id="type" name="type" maxLength={100} placeholder="e.g. Residential" list="building-types" autoComplete="off" />
          <datalist id="building-types">
            {BUILDING_TYPES.map((t) => <option key={t} value={t} />)}
          </datalist>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="gfa" className="justify-between">
            Gross floor area (GFA) <Optional />
          </Label>
          <div className="relative">
            <Input id="gfa" name="gfa" type="number" min="0" step="any" placeholder="e.g. 2400" className="pr-10" aria-describedby="gfa-help" />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-gray-400">m²</span>
          </div>
          <p id="gfa-help" className="text-xs leading-relaxed text-gray-500">Total area of all storeys, used for per-m² results. You can add it later.</p>
        </div>

        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
      </div>

      <div className="border-t px-5 py-4">
        <Button type="submit" disabled={busy} className="w-full">
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
          {busy ? 'Creating…' : 'Create project'}
        </Button>
      </div>
    </form>
  );
}
