'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Token = { id: number; name: string; prefix: string; createdAt: string; lastUsedAt: string | null };

const date = (s: string | null) => (s ? new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'never');

export function TokensClient({ endpoint, initial }: { endpoint: string; initial: Token[] }) {
  const [tokens, setTokens] = useState<Token[]>(initial);
  const [name, setName] = useState('');
  const [created, setCreated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/settings/api-tokens', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
      const body = await res.json();
      if (!res.ok) return setError(body.error);
      const { token, ...row } = body;
      setTokens([row, ...tokens]);
      setCreated(token);
      setName('');
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: number) {
    if (!confirm('Revoke this token? Clients using it stop working immediately.')) return;
    setError(null);
    const res = await fetch(`/api/settings/api-tokens?id=${id}`, { method: 'DELETE' });
    if (!res.ok) return setError((await res.json()).error);
    setTokens(tokens.filter((t) => t.id !== id));
  }

  const shown = created ?? 'cai_…';
  const claudeCode = `claude mcp add --transport http carbonarchitect ${endpoint} --header "Authorization: Bearer ${shown}"`;
  const jsonConfig = JSON.stringify({ mcpServers: { carbonarchitect: { type: 'http', url: endpoint, headers: { Authorization: `Bearer ${shown}` } } } }, null, 2);

  return (
    <div className="mt-6 space-y-8">
      <section>
        <h2 className="text-lg font-medium text-gray-900">Tokens</h2>
        <div className="mt-3 flex gap-2">
          <Input placeholder="Token name, e.g. Claude Desktop" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
          <Button onClick={create} disabled={busy || !name.trim()}>Create token</Button>
        </div>
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
        {created && (
          <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
            <p className="font-medium text-amber-900">Copy this token now. It will not be shown again.</p>
            <code className="mt-2 block break-all rounded bg-white p-2 font-mono text-xs">{created}</code>
            <Button variant="outline" size="sm" className="mt-2" onClick={() => navigator.clipboard.writeText(created)}>Copy</Button>
          </div>
        )}
        <ul className="mt-4 divide-y rounded-md border">
          {tokens.length === 0 && <li className="p-3 text-sm text-gray-500">No tokens yet.</li>}
          {tokens.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-4 p-3 text-sm">
              <div>
                <div className="font-medium text-gray-900">{t.name}</div>
                <div className="text-gray-500"><code>{t.prefix}…</code> · created {date(t.createdAt)} · last used {date(t.lastUsedAt)}</div>
              </div>
              <Button variant="outline" size="sm" onClick={() => revoke(t.id)}>Revoke</Button>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-medium text-gray-900">Connect a client</h2>
        <p className="mt-1 text-sm text-gray-600">Endpoint (Streamable HTTP): <code>{endpoint}</code></p>
        <p className="mt-3 text-sm font-medium text-gray-900">Claude Code</p>
        <pre className="mt-1 overflow-x-auto rounded bg-gray-100 p-3 text-xs">{claudeCode}</pre>
        <p className="mt-3 text-sm font-medium text-gray-900">Cursor and other clients (JSON config)</p>
        <pre className="mt-1 overflow-x-auto rounded bg-gray-100 p-3 text-xs">{jsonConfig}</pre>
      </section>
    </div>
  );
}
