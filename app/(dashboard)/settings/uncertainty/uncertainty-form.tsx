'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { QUANTITY_SOURCES, QUANTITY_SOURCE_HELP, QUANTITY_SOURCE_LABEL, type QuantitySource } from '@/lib/import/quantity-source';
import { EPD_QUALITY_CLASSES, EPD_QUALITY_LABEL, MAX_HALF_WIDTH, type EpdQualityClass, type UncertaintySettings } from '@/lib/calc/uncertainty';

type Form = Record<string, string>;

const toPct = (x: number) => String(Math.round(x * 1000) / 10);
const fieldsOf = (s: UncertaintySettings): Form => ({
  ...Object.fromEntries(QUANTITY_SOURCES.map((q) => [`quantity.${q}`, toPct(s.quantity[q])])),
  ...Object.fromEntries(EPD_QUALITY_CLASSES.map((c) => [`epd.${c}`, toPct(s.epd[c])])),
  conversion: toPct(s.conversion),
});

const EPD_HELP: Record<EpdQualityClass, string> = {
  product_specific: 'EPD for one manufacturer’s product (no average or generic flag).',
  industry_average: 'Average EPD (flag link_average).',
  generic: 'Generic or representative dataset (flags generic_dataset, representative_dataset).',
};

export function UncertaintyForm({ settings, defaults }: { settings: UncertaintySettings; defaults: UncertaintySettings }) {
  const router = useRouter();
  const [form, setForm] = useState<Form>(fieldsOf(settings));
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const max = MAX_HALF_WIDTH * 100;

  async function save() {
    setError(null);
    const num = (k: string) => Number(form[k]) / 100;
    const values = Object.keys(form).map(num);
    if (values.some((v) => !Number.isFinite(v) || v < 0 || v > MAX_HALF_WIDTH)) return setError(`Each range must be between 0 and ${max} %.`);
    const body = {
      quantity: Object.fromEntries(QUANTITY_SOURCES.map((q) => [q, num(`quantity.${q}`)])),
      epd: Object.fromEntries(EPD_QUALITY_CLASSES.map((c) => [c, num(`epd.${c}`)])),
      conversion: num('conversion'),
    };
    const res = await fetch('/api/settings/uncertainty', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) return setError((await res.json()).error);
    setStatus('Saved');
    router.refresh();
  }

  async function reset() {
    setError(null);
    const res = await fetch('/api/settings/uncertainty', { method: 'DELETE' });
    if (!res.ok) return setError((await res.json()).error);
    setForm(fieldsOf(defaults));
    setStatus('Back to defaults');
    router.refresh();
  }

  const field = (key: string, label: string, help: string, def: number) => (
    <div key={key} className="flex items-center justify-between gap-4 py-2">
      <div>
        <label htmlFor={key} className="text-sm font-medium text-gray-900">{label}</label>
        <p className="text-xs text-gray-500">{help} Default ±{toPct(def)} %.</p>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-sm text-gray-500">±</span>
        <Input id={key} type="number" min="0" max={max} step="0.5" value={form[key]} onChange={(e) => { setStatus(null); setForm({ ...form, [key]: e.target.value }); }} className="w-24" />
        <span className="text-sm text-gray-500">%</span>
      </div>
    </div>
  );

  return (
    <div className="mt-6 space-y-6">
      {error && <p className="text-sm text-red-600">{error}</p>}
      <section className="rounded-xl border bg-white p-4">
        <h2 className="font-medium text-gray-900">Quantity, by where it came from</h2>
        <div className="divide-y">
          {QUANTITY_SOURCES.map((q: QuantitySource) => field(`quantity.${q}`, QUANTITY_SOURCE_LABEL[q], QUANTITY_SOURCE_HELP[q], defaults.quantity[q]))}
        </div>
      </section>
      <section className="rounded-xl border bg-white p-4">
        <h2 className="font-medium text-gray-900">EPD values, by data quality</h2>
        <div className="divide-y">
          {EPD_QUALITY_CLASSES.map((c) => field(`epd.${c}`, EPD_QUALITY_LABEL[c], EPD_HELP[c], defaults.epd[c]))}
        </div>
      </section>
      <section className="rounded-xl border bg-white p-4">
        <h2 className="font-medium text-gray-900">Conversion factors</h2>
        {field('conversion', 'Density and thickness', 'Used when a quantity is converted to the EPD’s declared unit.', defaults.conversion)}
      </section>
      <div className="flex items-center gap-3">
        <Button onClick={save}>Save</Button>
        <Button variant="outline" onClick={reset}>Reset to defaults</Button>
        {status && <span className="text-sm text-gray-600">{status}</span>}
      </div>
    </div>
  );
}
