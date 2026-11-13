/**
 * Probe a public soda4LCA node and save raw responses as fixtures.
 * Sends no auth and no identifying headers.
 *
 *   SODA4LCA_BASE_URL=https://data.environdec.com/resource npx tsx scripts/soda4lca-probe.mts search "ready-mix concrete" [out.json]
 *   SODA4LCA_BASE_URL=... npx tsx scripts/soda4lca-probe.mts process <uuid> [version] [out.json]
 *   SODA4LCA_BASE_URL=... npx tsx scripts/soda4lca-probe.mts flow <uuid> [out.json]
 *
 * Contact data sets referenced from a process can carry a person's name or e-mail
 * (data generator, verifier). Every contact reference except the dataset owner,
 * the registration authority and the publisher is replaced before writing.
 */
import { writeFileSync } from 'fs';

const base = (process.env.SODA4LCA_BASE_URL ?? 'https://oekobaudat.de/OEKOBAU.DAT/resource').replace(/\/+$/, '');
const [mode, a, b, c] = process.argv.slice(2);

function url(): { u: string; out?: string } {
  if (mode === 'search') return { u: `${base}/processes?search=true&format=json&pageSize=10&name=${encodeURIComponent(a)}`, out: b };
  if (mode === 'process') {
    const isVersion = b && /^\d+\.\d+\.\d+$/.test(b);
    return { u: `${base}/processes/${a}?format=json${isVersion ? `&version=${b}` : ''}`, out: isVersion ? c : b };
  }
  if (mode === 'flow') return { u: `${base}/flows/${a}?format=json`, out: b };
  throw new Error('usage: search <q> | process <uuid> [version] | flow <uuid>  [out.json]');
}

const KEEP_CONTACT = new Set(['referenceToOwnershipOfDataSet', 'referenceToRegistrationAuthority', 'referenceToPublisher']);

function scrubContacts(v: unknown, key = ''): unknown {
  if (Array.isArray(v)) return v.map((x) => scrubContacts(x, key));
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (o.type === 'contact data set' && !KEEP_CONTACT.has(key)) {
      return { ...o, shortDescription: [{ value: '[redacted contact]', lang: 'en' }] };
    }
    // `{ name: 'referenceToPublisher', value: {...} }` entries in ILCD `other.anies`
    const named = typeof o.name === 'string' && 'value' in o ? o.name : null;
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, scrubContacts(x, k === 'value' && named ? named : k)]));
  }
  return v;
}

const { u, out } = url();
const t0 = Date.now();
const res = await fetch(u, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(60_000) });
const text = await res.text();
console.error(`${res.status} ${u} (${Date.now() - t0} ms, ${text.length} bytes)`);
if (!res.ok) process.exit(1);
const json = scrubContacts(JSON.parse(text));
if (out) writeFileSync(out, JSON.stringify(json, null, 2) + '\n');
console.log(JSON.stringify(json, null, 1).slice(0, 3000));
