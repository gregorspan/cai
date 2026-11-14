import { and, desc, eq, isNull } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { apiTokens } from '@/lib/db/schema';
import { optionalEnv } from '@/lib/env';
import { pageTeam } from '@/lib/views';
import { TokensClient } from './tokens-client';

export const dynamic = 'force-dynamic';

export default async function McpSettingsPage() {
  const { user, teamId } = await pageTeam();
  const tokens = await db
    .select({ id: apiTokens.id, name: apiTokens.name, prefix: apiTokens.prefix, createdAt: apiTokens.createdAt, lastUsedAt: apiTokens.lastUsedAt })
    .from(apiTokens)
    .where(and(eq(apiTokens.userId, user.id), eq(apiTokens.teamId, teamId), isNull(apiTokens.revokedAt)))
    .orderBy(desc(apiTokens.createdAt));
  const endpoint = `${(optionalEnv('BASE_URL') ?? 'http://localhost:3000').replace(/\/$/, '')}/api/mcp`;
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8">
      <h1 className="text-2xl font-semibold text-gray-900">MCP access</h1>
      <p className="mt-1 text-sm text-gray-600">
        Connect an AI client such as Claude or Cursor to your team&rsquo;s projects through the Model Context Protocol. The client can list projects and variants, read totals, line items, ledger entries and EPDs, compare variants and ask the optimizer for a what-if. It cannot change anything. A token acts as you, within your team.
      </p>
      <TokensClient
        endpoint={endpoint}
        initial={tokens.map((t) => ({ ...t, createdAt: t.createdAt.toISOString(), lastUsedAt: t.lastUsedAt?.toISOString() ?? null }))}
      />
    </main>
  );
}
