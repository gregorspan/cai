import Link from 'next/link';
import { HelpCircle } from 'lucide-react';
import { GLOSSARY, type GlossaryKey } from '@/lib/glossary';
import { cn } from '@/lib/utils';

/**
 * A domain term with its plain-language definition on hover/focus.
 * Pure CSS (no client JS), so it works in server components and table headers.
 */
export function Term({ k, children, align = 'left' }: { k: GlossaryKey; children?: React.ReactNode; align?: 'left' | 'right' }) {
  const g = GLOSSARY[k];
  return (
    <span className="group relative inline-block">
      <span tabIndex={0} aria-describedby={`term-${k}`} className="cursor-help border-b border-dotted border-current/50 outline-none focus-visible:ring-2 focus-visible:ring-blue-300 rounded-sm">
        {children ?? g.term}
      </span>
      <span
        id={`term-${k}`}
        role="tooltip"
        className={cn(
          'pointer-events-none invisible absolute top-full z-40 mt-1 w-72 rounded-lg border bg-white p-3 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-gray-700 opacity-0 shadow-lg transition group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100',
          align === 'right' ? 'right-0' : 'left-0',
        )}
      >
        <b className="text-gray-900">{g.term}:</b> {g.short}
      </span>
    </span>
  );
}

/** A short "what is this screen for" box with a link to the help page. */
export function Intro({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-3 rounded-xl border border-blue-100 bg-blue-50/60 px-4 py-3 text-sm text-gray-700">
      <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#2a78d6]" aria-hidden />
      <div>
        {children}{' '}
        <Link href="/help" className="whitespace-nowrap text-blue-700 underline">How it works</Link>
      </div>
    </div>
  );
}
