import { describe, expect, it } from 'vitest';
import { computeVariant } from '@/lib/calc/engine';
import { canonicalize, hmacHex, sha256Hex, signPayload } from '@/lib/receipt/canonical';
import { buildReceiptPayload, receiptEnvelopeSchema, type ReceiptEnvelope } from '@/lib/receipt/receipt';
import { verifyReceipt, type EpdLookup } from '@/lib/receipt/verify';
import { concreteVariantLines, fixtureEpd } from './helpers';

const SECRET = 'test-secret-0123456789abcdef0123456789abcdef';

describe('canonicalize', () => {
  it('sorts keys recursively and drops whitespace', () => {
    expect(canonicalize({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: 'x' } })).toBe('{"a":{"c":"x","d":[3,{"y":2,"z":1}]},"b":1}');
  });
  it('is independent of key insertion order', () => {
    expect(canonicalize({ a: 1, b: 2 })).toBe(canonicalize({ b: 2, a: 1 }));
  });
  it('drops undefined, keeps null, rejects NaN', () => {
    expect(canonicalize({ a: undefined, b: null })).toBe('{"b":null}');
    expect(() => canonicalize({ a: NaN })).toThrow();
  });
  it('round-trips numbers exactly', () => {
    const n = 0.1 + 0.2;
    expect(JSON.parse(canonicalize({ n })).n).toBe(n);
  });
});

describe('signPayload', () => {
  it('computes sha256 and HMAC-SHA256 over the canonical form', () => {
    const s = signPayload({ b: 2, a: 1 }, SECRET);
    expect(s.canonical).toBe('{"a":1,"b":2}');
    expect(s.sha256).toBe(sha256Hex('{"a":1,"b":2}'));
    expect(s.hmac).toBe(hmacHex(SECRET, '{"a":1,"b":2}'));
    expect(s.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it('free plan: no HMAC', () => {
    expect(signPayload({ a: 1 }, null).hmac).toBeNull();
  });
});

async function makeEnvelope(secret: string | null): Promise<ReceiptEnvelope> {
  const result = computeVariant(await concreteVariantLines(), { gfaM2: 320 });
  const payload = buildReceiptPayload(result, {
    generatedAt: '2026-11-13T12:00:00.000Z',
    signed: !!secret,
    project: { name: 'Stavba M', gfaM2: 320 },
    variant: { name: 'A beton', boqFilename: 'popis_Stavba_M_A_beton.xlsx', ifcFilename: 'Stavba_M_A_beton.ifc' },
    lineExtras: new Map(),
  });
  const { sha256, hmac } = signPayload(payload, secret);
  // round-trip through JSON like a downloaded file
  return receiptEnvelopeSchema.parse(JSON.parse(JSON.stringify({ receipt_id: 1, payload, sha256, hmac })));
}

const epdCache: Record<string, ReturnType<typeof fixtureEpd>> = Object.fromEntries(
  [2432, 1327, 298, 6421].map((id) => {
    const e = fixtureEpd(id);
    return [`${e.source}|${e.externalId}`, e];
  })
);
const lookup: EpdLookup = async (source, externalId) => {
  const e = epdCache[`${source}|${externalId}`];
  return e ? [{ stages: e.stages, validUntil: e.validUntil ?? null, origin: 'cache' }] : [];
};
const NOW = new Date('2026-11-13T12:00:00Z');

describe('receipt + verifier', () => {
  it('builds a receipt with traceable lines and excluded lines', async () => {
    const env = await makeEnvelope(SECRET);
    expect(env.payload.schema).toBe('carbonproof.receipt/1');
    expect(env.payload.lines.length).toBeGreaterThan(0);
    expect(env.payload.excluded_lines.length).toBeGreaterThan(0);
    const l = env.payload.lines[0];
    expect(l.epd.external_id).toMatch(/^\d+:\d+$/);
    expect(l.stages[0]).toHaveProperty('gwp_per_declared_unit');
  });

  it('an unchanged receipt verifies', async () => {
    const report = await verifyReceipt(await makeEnvelope(SECRET), { secret: SECRET, lookupEpd: lookup, now: NOW });
    const failing = report.checks.filter((c) => c.status === 'fail');
    expect(failing).toEqual([]);
    expect(report.verified).toBe(true);
    expect(report.issueCount).toBe(0);
  });

  it('a tampered receipt (one EPD value changed, one stage deleted) reports both', async () => {
    const env = await makeEnvelope(SECRET);
    const concreteIdx = env.payload.lines.findIndex((l) => l.epd.external_id === '2432:2935');
    const rebarIdx = env.payload.lines.findIndex((l) => l.epd.external_id === '1327:1617');
    const concrete = env.payload.lines[concreteIdx];
    concrete.stages.find((s) => s.stage === 'A1-A3')!.gwp_per_declared_unit = 120; // was 241
    const rebar = env.payload.lines[rebarIdx];
    rebar.stages = rebar.stages.filter((s) => s.stage !== 'C3'); // delete a stage

    const report = await verifyReceipt(env, { secret: SECRET, lookupEpd: lookup, now: NOW });
    expect(report.verified).toBe(false);
    const all = report.checks.flatMap((c) => c.issues);
    const epdIssues = report.checks.find((c) => c.id === 'epd_source')!.issues;

    expect(epdIssues.some((i) => i.includes(`row ${concrete.line_item.row_index}`) && i.includes('A1-A3 value 120 differs') && i.includes('241'))).toBe(true);
    expect(epdIssues.some((i) => i.includes(`row ${rebar.line_item.row_index}`) && i.includes('stage C3') && i.includes('missing from the receipt'))).toBe(true);
    expect(report.checks.find((c) => c.id === 'signature')!.status).toBe('fail');
    expect(report.checks.find((c) => c.id === 'lines')!.issues.some((i) => i.includes(`row ${concrete.line_item.row_index}`))).toBe(true);
    expect(report.checks.find((c) => c.id === 'totals')!.status).toBe('fail');
    expect(report.issueCount).toBe(all.length);
  });

  it('detects D added to the A–C total', async () => {
    const env = await makeEnvelope(SECRET);
    env.payload.totals['A-C_declared'] += env.payload.totals.D;
    const report = await verifyReceipt(env, { secret: SECRET, now: NOW });
    expect(report.checks.find((c) => c.id === 'totals')!.issues.join()).toMatch(/includes module D/);
  });

  it('flags expired EPDs', async () => {
    const report = await verifyReceipt(await makeEnvelope(SECRET), { secret: SECRET, now: new Date('2031-01-01') });
    expect(report.checks.find((c) => c.id === 'epd_source')!.issues.join()).toMatch(/expired/);
  });

  it('unsigned free-plan receipts are not verified', async () => {
    const report = await verifyReceipt(await makeEnvelope(null), { secret: SECRET, now: NOW });
    expect(report.checks.find((c) => c.id === 'signature')!.issues.join()).toMatch(/unsigned/);
  });

  it('checks quantities against an uploaded bill of quantities', async () => {
    const env = await makeEnvelope(SECRET);
    const rows = env.payload.lines.map((l) => ({ rowIndex: l.line_item.row_index, quantity: l.line_item.quantity, unit: l.line_item.unit }));
    rows[0] = { ...rows[0], quantity: rows[0].quantity + 1 };
    const report = await verifyReceipt(env, { secret: SECRET, boqRows: rows, now: NOW });
    const boq = report.checks.find((c) => c.id === 'boq')!;
    expect(boq.status).toBe('fail');
    expect(boq.issues).toHaveLength(1);
  });
});

describe('verifier EPD references', () => {
  it('reports an issue once when cache and live Quarry agree', async () => {
    const env = await makeEnvelope(SECRET);
    env.payload.lines[0].stages[0].gwp_per_declared_unit += 1;
    const both: EpdLookup = async (s, id) => [...(await lookup(s, id)), ...(await lookup(s, id)).map((r) => ({ ...r, origin: 'quarry_live' as const }))];
    const report = await verifyReceipt(env, { secret: SECRET, lookupEpd: both, now: NOW });
    const issues = report.checks.find((c) => c.id === 'epd_source')!.issues;
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatch(/cache \+ quarry_live/);
  });
});
