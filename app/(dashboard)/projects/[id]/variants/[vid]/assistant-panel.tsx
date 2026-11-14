'use client';

import { Fragment, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { fmtKg } from '@/lib/format';
import { CITATION_RE, numbersInText } from '@/lib/assistant/grounding';
import type { AssistantAnswer } from '@/lib/assistant/assistant';

type Message = { role: 'user' | 'assistant'; text: string; answer?: AssistantAnswer };

const SUGGESTIONS = ['Why is the biggest hotspot so high?', 'What drives this variant’s carbon?', 'Which lines are not counted, and why?', 'What if we cut A1–A3 by 20%?'];

/** Text with **bold** and unverified numbers marked. */
function Text({ text, flagged }: { text: string; flagged: Set<string> }) {
  const out: ReactNode[] = [];
  text.split(/(\*\*[^*]+\*\*)/).forEach((chunk, i) => {
    const bold = chunk.startsWith('**') && chunk.endsWith('**') && chunk.length > 4;
    const body = bold ? chunk.slice(2, -2) : chunk;
    const parts: ReactNode[] = [];
    let at = 0;
    for (const n of numbersInText(body)) {
      if (!flagged.has(n.raw)) continue;
      parts.push(body.slice(at, n.index));
      parts.push(
        <mark key={n.index} className="rounded bg-red-100 px-0.5 text-red-800" title="Not found in any tool result: unverified">
          {n.raw}
        </mark>
      );
      at = n.index + n.raw.length;
    }
    parts.push(body.slice(at));
    out.push(bold ? <b key={i}>{parts}</b> : <Fragment key={i}>{parts}</Fragment>);
  });
  return <>{out}</>;
}

function Answer({ a }: { a: AssistantAnswer }) {
  const flagged = new Set(a.grounding.ungrounded);
  const nodes: ReactNode[] = [];
  let at = 0;
  for (const m of a.answer.matchAll(new RegExp(CITATION_RE.source, 'g'))) {
    nodes.push(<Text key={`t${at}`} text={a.answer.slice(at, m.index)} flagged={flagged} />);
    const ref = `${m[1]}:${m[2]}`;
    const c = a.citations[ref];
    const label = c?.label ?? ref;
    nodes.push(
      c?.href ? (
        <a key={`c${m.index}`} href={c.href} target={m[1] === 'epd' ? '_blank' : undefined} rel="noreferrer" className="mx-0.5 rounded bg-blue-50 px-1 text-xs text-blue-700 hover:underline" title={ref}>
          {label}
        </a>
      ) : (
        <span key={`c${m.index}`} className={`mx-0.5 rounded px-1 text-xs ${c ? 'bg-gray-100 text-gray-700' : 'bg-red-100 text-red-800'}`} title={c ? ref : 'No tool returned this reference'}>
          {label}
        </span>
      )
    );
    at = (m.index ?? 0) + m[0].length;
  }
  nodes.push(<Text key="end" text={a.answer.slice(at)} flagged={flagged} />);
  return (
    <div className="space-y-2">
      <div className="whitespace-pre-wrap">{nodes}</div>
      {!a.grounding.ok && (
        <p className="rounded bg-amber-50 p-2 text-xs text-amber-800">
          Check failed: {[
            a.grounding.ungrounded.length && `${a.grounding.ungrounded.length} number(s) not found in the ledger (marked red)`,
            a.grounding.uncited.length && `${a.grounding.uncited.length} sentence(s) without a source`,
            a.grounding.unknownRefs.length && `unknown references ${a.grounding.unknownRefs.join(', ')}`,
          ].filter(Boolean).join('; ')}. Treat those parts as unverified.
        </p>
      )}
      {a.toolCalls.length > 0 && <p className="text-[11px] text-gray-400">Looked up: {[...new Set(a.toolCalls.map((c) => c.name))].join(', ')}</p>}
    </div>
  );
}

export function AssistantPanel({ variantId, projectId, canApply }: { variantId: number; projectId: number; canApply: boolean }) {
  const router = useRouter();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const next: Message[] = [...messages, { role: 'user', text: q }];
    setMessages(next);
    setInput('');
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/variants/${variantId}/assistant`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: next.map(({ role, text }) => ({ role, text })) }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'The assistant failed');
      setMessages([...next, { role: 'assistant', text: body.answer, answer: body }]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function apply(p: NonNullable<AssistantAnswer['proposal']>) {
    setApplying(true);
    setError(null);
    const res = await fetch(`/api/variants/${variantId}/apply-swaps`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ swaps: p.swaps.map((s) => ({ lineItemIds: s.lineItemIds, quarryProductId: s.quarryProductId })) }),
    });
    const body = await res.json();
    setApplying(false);
    if (!res.ok) return setError(body.error);
    router.push(`/projects/${projectId}?variant=${body.variantId}#variant`);
  }

  return (
    <section className="space-y-4">
      <p className="text-sm text-gray-600">
        Ask about this variant. The assistant looks numbers up in the calculation ledger and links every number to its line or EPD; it never estimates carbon values itself.
        What-if questions only propose changes: nothing is saved until you click Apply.
      </p>
      <div className="space-y-3 rounded-xl border bg-white p-4">
        {messages.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button key={s} type="button" onClick={() => ask(s)} className="rounded-full border px-3 py-1 text-xs text-gray-700 hover:bg-gray-50">
                {s}
              </button>
            ))}
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'ml-auto max-w-[80%] rounded-lg bg-gray-900 px-3 py-2 text-sm text-white' : 'max-w-[90%] rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-800'}>
            {m.answer ? <Answer a={m.answer} /> : m.text}
            {m.answer?.proposal && m.answer.proposal.swaps.length > 0 && (
              <div className="mt-2 rounded border bg-white p-2 text-xs">
                <div className="font-medium">Proposed swaps (not applied)</div>
                <ul className="mt-1 list-disc pl-4">
                  {m.answer.proposal.swaps.map((s) => (
                    <li key={`${s.materialText}-${s.quarryProductId}`}>
                      {s.materialText} → {s.alternative}: saves {fmtKg(s.savedKg)} kg CO₂e
                    </li>
                  ))}
                </ul>
                {canApply && (
                  <Button className="mt-2" size="sm" onClick={() => apply(m.answer!.proposal!)} disabled={applying}>
                    {applying ? 'Creating…' : 'Apply (creates an optimized copy)'}
                  </Button>
                )}
              </div>
            )}
          </div>
        ))}
        {busy && <p className="text-xs text-gray-500">Looking it up in the ledger…</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="e.g. Why is this wall so high?"
            maxLength={4000}
            className="flex-1 rounded-md border px-3 py-2 text-sm"
            aria-label="Question"
          />
          <Button type="submit" disabled={busy || !input.trim()}>Ask</Button>
          {messages.length > 0 && (
            <Button type="button" variant="outline" onClick={() => setMessages([])} disabled={busy}>
              Clear
            </Button>
          )}
        </form>
      </div>
    </section>
  );
}
