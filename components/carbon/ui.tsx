import Link from 'next/link';
import { Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { STATUS_HELP } from '@/lib/glossary';

export function Badge({ tone = 'gray', children, title }: { tone?: 'gray' | 'green' | 'amber' | 'red' | 'blue'; children: React.ReactNode; title?: string }) {
  const tones = {
    gray: 'bg-gray-100 text-gray-700 ring-gray-200',
    green: 'bg-green-50 text-green-800 ring-green-200',
    amber: 'bg-amber-50 text-amber-800 ring-amber-200',
    red: 'bg-red-50 text-red-800 ring-red-200',
    blue: 'bg-blue-50 text-blue-800 ring-blue-200',
  };
  return (
    <span title={title} className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap', tones[tone])}>
      {children}
    </span>
  );
}

const STATUS: Record<string, { tone: 'gray' | 'green' | 'amber' | 'red' | 'blue'; label: string }> = {
  auto: { tone: 'blue', label: 'auto-matched' },
  confirmed: { tone: 'green', label: 'confirmed' },
  needs_review: { tone: 'amber', label: 'needs review' },
  rejected: { tone: 'red', label: 'rejected' },
  no_match: { tone: 'gray', label: 'no match' },
  uploaded: { tone: 'gray', label: 'uploaded' },
  matching: { tone: 'blue', label: 'matching' },
  ready: { tone: 'green', label: 'ready' },
  error: { tone: 'red', label: 'error' },
};
export function StatusChip({ status }: { status: string | null }) {
  const s = STATUS[status ?? 'no_match'] ?? { tone: 'gray' as const, label: status ?? '–' };
  return <Badge tone={s.tone} title={STATUS_HELP[status ?? 'no_match']}>{s.label}</Badge>;
}

export function StatTile({ label, value, unit, hint }: { label: React.ReactNode; value: string; unit?: string; hint?: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-white p-4">
      <div className="text-xs font-medium text-gray-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-gray-900">
        {value} {unit && <span className="text-sm font-normal text-gray-500">{unit}</span>}
      </div>
      {hint && <div className="mt-1 text-xs text-gray-500">{hint}</div>}
    </div>
  );
}

export function Banner({ tone = 'amber', children }: { tone?: 'amber' | 'red' | 'blue' | 'green'; children: React.ReactNode }) {
  const tones = {
    amber: 'border-amber-200 bg-amber-50 text-amber-900',
    red: 'border-red-200 bg-red-50 text-red-900',
    blue: 'border-blue-200 bg-blue-50 text-blue-900',
    green: 'border-green-200 bg-green-50 text-green-900',
  };
  return <div className={cn('rounded-lg border px-4 py-3 text-sm', tones[tone])}>{children}</div>;
}

export function Locked({ feature, children }: { feature: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed bg-gray-50 p-6 text-center">
      <Lock className="mx-auto h-5 w-5 text-gray-400" />
      <p className="mt-2 text-sm font-medium text-gray-900">{feature} is part of the Studio plan</p>
      {children && <p className="mt-1 text-sm text-gray-600">{children}</p>}
      <Link href="/pricing" className="mt-4 inline-flex rounded-full bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700">
        Upgrade to Studio
      </Link>
    </div>
  );
}

export function Th({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <th className={cn('px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500', className)}>{children}</th>;
}
export function Td({ children, className, colSpan }: { children?: React.ReactNode; className?: string; colSpan?: number }) {
  return <td colSpan={colSpan} className={cn('px-3 py-2 align-top text-sm text-gray-800', className)}>{children}</td>;
}

/** Collapsible section: keeps detail one click away instead of on the page by default. */
export function Details({ summary, children, className, open }: { summary: React.ReactNode; children: React.ReactNode; className?: string; open?: boolean }) {
  return (
    <details open={open} className={cn('group rounded-xl border bg-white', className)}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-medium text-gray-900 hover:bg-gray-50 [&::-webkit-details-marker]:hidden">
        <span>{summary}</span>
        <span className="text-gray-400 transition-transform group-open:rotate-90" aria-hidden>›</span>
      </summary>
      <div className="border-t px-4 py-4">{children}</div>
    </details>
  );
}

/** Ranked horizontal bars with value and share; easier to scan than a two-column table. */
export function BarList({ rows, total, unit = 't' }: { rows: { key: string; value: number }[]; total: number; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  return (
    <ul className="mt-3 space-y-2 text-sm">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
          <span className="truncate text-gray-700" title={r.key}>{r.key}</span>
          <span className="tabular-nums text-gray-900">
            {(r.value / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} {unit}
            {total > 0 && <span className="ml-1 text-xs text-gray-500">{Math.round((r.value / total) * 100)}%</span>}
          </span>
          <div className="col-span-2 h-1.5 overflow-hidden rounded-full bg-gray-100">
            <div className={cn('h-full rounded-full', r.value < 0 ? 'bg-[#1baf7a]' : 'bg-[#2a78d6]')} style={{ width: `${Math.max(1, (Math.abs(r.value) / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
