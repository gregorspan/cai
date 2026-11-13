import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { requireEnv, optionalEnv } from '@/lib/env';
import { quarrySearchSchema, quarryProductSchema, quarryCompanySchema, type QuarryCompany, type QuarrySearch } from './normalize';

/**
 * Quarry MCP client: one connection per server process, 20 s per call, 2 retries.
 * Tool names and argument shapes: docs/QUARRY_TOOLS.md.
 */

const CALL_TIMEOUT_MS = 20_000;
const RETRIES = 2;

type State = {
  client: Client | null;
  connecting: Promise<Client> | null;
  lastOkAt: number | null;
  lastError: string | null;
  lastErrorAt: number | null;
  productCache: Map<number, { at: number; value: unknown }>;
  companyCache?: Map<number, { at: number; value: QuarryCompany }>;
};

const g = globalThis as unknown as { __quarry?: State };
const state: State = (g.__quarry ??= {
  client: null,
  connecting: null,
  lastOkAt: null,
  lastError: null,
  lastErrorAt: null,
  productCache: new Map(),
});

export class QuarryUnavailableError extends Error {
  constructor(message: string) {
    super(`Quarry is unreachable: ${message}`);
    this.name = 'QuarryUnavailableError';
  }
}

async function connect(): Promise<Client> {
  if (state.client) return state.client;
  if (state.connecting) return state.connecting;
  state.connecting = (async () => {
    const url = new URL(requireEnv('QUARRY_MCP_URL'));
    const token = optionalEnv('QUARRY_MCP_TOKEN');
    const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
    const client = new Client({ name: 'carbonarchitect', version: '1.0.0' });
    try {
      await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }), {
        timeout: CALL_TIMEOUT_MS,
      });
    } catch (streamErr) {
      // Fall back to the legacy SSE transport if the server only speaks SSE.
      const sseClient = new Client({ name: 'carbonarchitect', version: '1.0.0' });
      try {
        await sseClient.connect(
          new SSEClientTransport(url, {
            requestInit: { headers },
            eventSourceInit: {
              fetch: (u, init) => fetch(u, { ...init, headers: { ...(init?.headers ?? {}), ...headers } }),
            },
          }),
          { timeout: CALL_TIMEOUT_MS }
        );
        state.client = sseClient;
        return sseClient;
      } catch {
        throw streamErr;
      }
    }
    state.client = client;
    return client;
  })().finally(() => {
    state.connecting = null;
  });
  return state.connecting;
}

async function reset() {
  const c = state.client;
  state.client = null;
  try {
    await c?.close();
  } catch {
    /* ignore */
  }
}

/** Calls a Quarry tool and returns the parsed JSON of its first text content block. */
export async function callQuarry(name: string, args: Record<string, unknown>): Promise<unknown> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    try {
      const client = await connect();
      const res = await client.callTool({ name, arguments: args }, undefined, { timeout: CALL_TIMEOUT_MS });
      const content = (res.content ?? []) as { type: string; text?: string }[];
      const text = content.find((c) => c.type === 'text')?.text;
      if (res.isError) throw new Error(`Quarry ${name} returned an error: ${text ?? 'unknown'}`);
      if (!text) throw new Error(`Quarry ${name} returned no text content`);
      state.lastOkAt = Date.now();
      return JSON.parse(text);
    } catch (e) {
      lastErr = e;
      await reset();
      if (attempt < RETRIES) await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
    }
  }
  state.lastError = (lastErr as Error)?.message ?? String(lastErr);
  state.lastErrorAt = Date.now();
  throw new QuarryUnavailableError(state.lastError);
}

/** True when the most recent Quarry call failed (drives the "offline" banner). */
export function quarryStatus(): { online: boolean | null; lastError: string | null } {
  if (state.lastErrorAt && (!state.lastOkAt || state.lastErrorAt > state.lastOkAt)) {
    return { online: false, lastError: state.lastError };
  }
  return { online: state.lastOkAt ? true : null, lastError: null };
}

export async function pingQuarry(): Promise<boolean> {
  try {
    await callQuarry('list_reference', { kind: 'document-types' });
    return true;
  } catch {
    return false;
  }
}

export type SearchProductsArgs = {
  q?: string;
  limit?: number;
  cursor?: string;
  category?: string[];
  country?: string;
  document_type?: string;
  epd?: 'valid';
  property?: string[];
};

export async function searchProducts(args: SearchProductsArgs): Promise<QuarrySearch> {
  return quarrySearchSchema.parse(await callQuarry('search_products', args));
}

const PRODUCT_TTL_MS = 60 * 60 * 1000;

/** get_product, cached in-process for an hour. Returns the raw (validated) product JSON. */
export async function getProduct(productId: number): Promise<unknown> {
  const hit = state.productCache.get(productId);
  if (hit && Date.now() - hit.at < PRODUCT_TTL_MS) return hit.value;
  const value = await callQuarry('get_product', { product_id: productId });
  quarryProductSchema.parse(value);
  state.productCache.set(productId, { at: Date.now(), value });
  return value;
}

/** get_company (name, domain, country, counts), cached in-process for an hour. */
export async function getCompany(companyId: number): Promise<QuarryCompany> {
  const cache = (state.companyCache ??= new Map());
  const hit = cache.get(companyId);
  if (hit && Date.now() - hit.at < PRODUCT_TTL_MS) return hit.value;
  const value = quarryCompanySchema.parse(await callQuarry('get_company', { company_id: companyId }));
  cache.set(companyId, { at: Date.now(), value });
  return value;
}

export async function searchDocuments(args: { q?: string; type?: string; validity?: 'valid' | 'expired' | 'unknown'; limit?: number }) {
  return callQuarry('search_documents', args);
}

export async function listReference(kind: 'categories' | 'document-types' | 'schemes' | 'properties') {
  return callQuarry('list_reference', { kind });
}

/** Closes the MCP connection (scripts call this so Node can exit). */
export async function closeQuarry() {
  await reset();
}
