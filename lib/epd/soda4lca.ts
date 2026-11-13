import { optionalEnv } from '@/lib/env';
import {
  normalizeSoda4lcaProcess,
  soda4lcaProcessSchema,
  soda4lcaSearchSchema,
  type Soda4lcaNormalizedEpd,
  type Soda4lcaSearchItem,
} from './soda4lca-normalize';

/**
 * soda4LCA REST client (ÖKOBAUDAT node by default, any node via SODA4LCA_BASE_URL,
 * e.g. https://oekobaudat.de/OEKOBAU.DAT/resource or https://data.environdec.com/resource).
 * Second EPD source after Quarry: Quarry → soda4LCA → local cache.
 * Public, read-only API: no auth, no identifying headers, 20 s per request, 1 retry.
 */

const CALL_TIMEOUT_MS = 20_000;
const RETRIES = 1;
const TTL_MS = 60 * 60 * 1000;

type State = { cache: Map<string, { at: number; value: unknown }> };
const g = globalThis as unknown as { __soda4lca?: State };
const state: State = (g.__soda4lca ??= { cache: new Map() });

export class Soda4lcaUnavailableError extends Error {
  constructor(message: string) {
    super(`soda4LCA is unreachable: ${message}`);
    this.name = 'Soda4lcaUnavailableError';
  }
}

export function soda4lcaBaseUrl(): string | null {
  const v = optionalEnv('SODA4LCA_BASE_URL');
  return v ? v.replace(/\/+$/, '') : null;
}

export function soda4lcaConfigured(): boolean {
  return soda4lcaBaseUrl() !== null;
}

async function getJson(path: string): Promise<unknown> {
  const base = soda4lcaBaseUrl();
  if (!base) throw new Soda4lcaUnavailableError('SODA4LCA_BASE_URL is not set');
  const url = `${base}${path}`;
  const hit = state.cache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  let lastErr: unknown;
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
      if (res.status === 404) throw Object.assign(new Error(`not found: ${path}`), { notFound: true });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${path}`);
      const value = (await res.json()) as unknown;
      state.cache.set(url, { at: Date.now(), value });
      return value;
    } catch (e) {
      if ((e as { notFound?: boolean }).notFound) throw e;
      lastErr = e;
      if (attempt < RETRIES) await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Soda4lcaUnavailableError((lastErr as Error)?.message ?? String(lastErr));
}

/** Searches process datasets by name. */
export async function searchProcesses(name: string, pageSize = 10): Promise<Soda4lcaSearchItem[]> {
  const qs = new URLSearchParams({ search: 'true', format: 'json', pageSize: String(pageSize), name });
  return soda4lcaSearchSchema.parse(await getJson(`/processes?${qs}`)).data;
}

/** Fetches one process dataset and its reference flow dataset (for the declared unit). */
export async function getProcessBundle(uuid: string, version?: string | null): Promise<{ process: unknown; flow: unknown | null }> {
  const qs = new URLSearchParams({ format: 'json' });
  if (version) qs.set('version', version);
  const process = await getJson(`/processes/${encodeURIComponent(uuid)}?${qs}`);
  const p = soda4lcaProcessSchema.parse(process);
  const refId = p.processInformation.quantitativeReference?.referenceToReferenceFlow?.[0];
  const flowId = p.exchanges?.exchange?.find((e) => e.dataSetInternalID === refId)?.referenceToFlowDataSet?.refObjectId;
  let flow: unknown | null = null;
  if (flowId) {
    try {
      flow = await getJson(`/flows/${encodeURIComponent(flowId)}?format=json`);
    } catch (e) {
      if (e instanceof Soda4lcaUnavailableError) throw e;
      flow = null; // flow not published on this node: normalizer flags the unit as unknown
    }
  }
  return { process, flow };
}

/** Fetches and normalizes one process; null when it carries no GWP values. */
export async function fetchSoda4lcaEpd(uuid: string, version?: string | null): Promise<Soda4lcaNormalizedEpd | null> {
  const bundle = await getProcessBundle(uuid, version);
  return normalizeSoda4lcaProcess({ ...bundle, baseUrl: soda4lcaBaseUrl() });
}

/** Parses `<uuid>:<version>` (the epds.external_id of soda4LCA EPDs). */
export function parseSoda4lcaExternalId(id: string): { uuid: string; version: string | null } {
  const [uuid, version] = id.split(':');
  return { uuid, version: version || null };
}
