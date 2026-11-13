import { fmtKg, fmtNum } from '@/lib/format';
import { QuantitySourceBadge } from '@/components/carbon/quantity-source-badge';
import type { QuantitySource } from '@/lib/import/quantity-source';

export type ProvenanceInfo = {
  quantity: number;
  unit: string;
  factor: number;
  conversionNote: string;
  gwp: number;
  declaredUnit: string;
  declaredUnitAmount: number;
  stage: string;
  epdName: string;
  documentCode?: string | null;
  sourceUrl?: string | null;
  page?: number | null;
  /** Where the quantity came from (display only; never used in the calculation). */
  quantitySource?: QuantitySource | null;
};

/**
 * Every EPD-derived number shows how it was computed on hover/focus:
 * quantity × factor × value ← EPD, stage, source, page.
 */
export function Provenance({ value, info, digits = 0 }: { value: number; info: ProvenanceInfo; digits?: number }) {
  return (
    <span className="group relative inline-block">
      <span tabIndex={0} className="cursor-help border-b border-dotted border-gray-400 tabular-nums outline-none">
        {fmtKg(value, digits)}
      </span>
      <span className="pointer-events-auto invisible absolute right-0 top-full z-30 mt-1 w-80 rounded-lg border bg-white p-3 text-left text-xs leading-relaxed text-gray-700 opacity-0 shadow-lg transition group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">
        <span className="block font-mono text-[11px] text-gray-900">
          {fmtNum(info.quantity)} {info.unit} × {fmtNum(info.factor, 4)} × {fmtNum(info.gwp, 4)}
          {info.declaredUnitAmount !== 1 ? ` ÷ ${info.declaredUnitAmount}` : ''} = {fmtKg(value, 2)} kg CO₂e
        </span>
        {info.quantitySource && (
          <span className="mt-1 flex items-center gap-1 text-gray-500">
            Quantity source: <QuantitySourceBadge source={info.quantitySource} />
          </span>
        )}
        <span className="mt-1 block text-gray-500">{info.conversionNote}</span>
        <span className="mt-1 block">
          ← <b>{info.epdName}</b>
          {info.documentCode ? ` (${info.documentCode})` : ''}, stage {info.stage}: {fmtNum(info.gwp, 4)} kg CO₂e per {info.declaredUnitAmount} {info.declaredUnit}
          {info.page ? `, page ${info.page}` : ''}
        </span>
        {info.sourceUrl && (
          <a href={info.sourceUrl} target="_blank" rel="noreferrer" className="mt-1 block truncate text-blue-700 underline">
            {info.sourceUrl}
          </a>
        )}
      </span>
    </span>
  );
}
