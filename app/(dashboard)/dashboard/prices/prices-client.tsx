'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Td, Th } from '@/components/carbon/ui';

type Row = { key: string; productName: string; materials: string[]; unit: string; price: number | null };

export function PricesClient({ rows }: { rows: Row[] }) {
  const [values, setValues] = useState<Record<string, string>>(Object.fromEntries(rows.map((r) => [r.key, r.price?.toString() ?? ''])));
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function save(r: Row) {
    setError(null);
    const v = values[r.key];
    const res = await fetch('/api/prices', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ material_key: r.key, unit: r.unit, eur_per_unit: v === '' ? null : Number(v) }) });
    if (!res.ok) return setError((await res.json()).error);
    setSaved(r.key);
    setTimeout(() => setSaved(null), 1500);
  }
  if (!rows.length) return <p className="mt-6 text-sm text-gray-500">No matched materials yet. Import and match a variant first.</p>;
  return (
    <div className="mt-6 overflow-x-auto rounded-xl border bg-white">
      {error && <p className="p-3 text-sm text-red-600">{error}</p>}
      <table className="min-w-full divide-y">
        <thead className="bg-gray-50"><tr><Th>EPD product</Th><Th>Used for</Th><Th>€ per unit</Th><Th></Th></tr></thead>
        <tbody className="divide-y">
          {rows.map((r) => (
            <tr key={r.key}>
              <Td><div className="font-medium">{r.productName}</div><div className="font-mono text-xs text-gray-400">{r.key}</div></Td>
              <Td className="text-xs">{r.materials.join(', ')}</Td>
              <Td><div className="flex items-center gap-2"><Input type="number" min="0" step="any" aria-label={`Price per ${r.unit} for ${r.productName}`} value={values[r.key]} onChange={(e) => setValues({ ...values, [r.key]: e.target.value })} className="w-32" /> <span className="text-sm text-gray-500">€/{r.unit}</span></div></Td>
              <Td><Button size="sm" variant="outline" onClick={() => save(r)}>{saved === r.key ? 'Saved' : 'Save'}</Button></Td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
