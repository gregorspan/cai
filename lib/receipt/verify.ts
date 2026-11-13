import {
  computeLine,
  computeVariant,
  STAGES,
  type EngineLine,
  type Stage,
} from '@/lib/calc/engine';
import { canonicalize, hmacHex, safeEqualHex, sha256Hex } from './canonical';
import { receiptEnvelopeSchema, type ReceiptEnvelope, type ReceiptLine } from './receipt';

export type CheckStatus = 'pass' | 'fail' | 'warn' | 'skipped';
export type VerifyCheck = {
  id: 'signature' | 'lines' | 'totals' | 'epd_source' | 'coverage' | 'boq';
  title: string;
  status: CheckStatus;
  issues: string[];
  notes: string[];
};
export type VerifyReport = {
  verified: boolean;
  issueCount: number;
  checks: VerifyCheck[];
  summary: { lines: number; totalA1A3: number | null; project: string | null; variant: string | null };
};

/** Reference stage values for an EPD, from our cache and/or live Quarry. */
export type EpdReference = {
  stages: Partial<Record<Stage, number>>;
  validUntil: string | null;
  origin: 'cache' | 'quarry_live' | 'cache + quarry_live';
};
export type EpdLookup = (source: string, externalId: string) => Promise<EpdReference[]>;

export type BoqRow = { rowIndex: number; quantity: number; unit: string };

export type VerifyOptions = {
  secret: string | null;
  lookupEpd?: EpdLookup;
  boqRows?: BoqRow[] | null;
  now?: Date;
};

const lineLabel = (l: ReceiptLine) =>
  `row ${l.line_item.row_index} (${l.line_item.material_text ?? l.line_item.description})`;

/** What the line's carbon was computed from: the layer when the receipt line is one layer of a row. */
export function calcBasis(l: ReceiptLine) {
  if (l.layer) return { quantity: l.layer.quantity, unit: l.layer.unit, thicknessM: l.layer.thickness_m, densityKgM3: null, materialText: l.layer.material_text };
  return {
    quantity: l.line_item.quantity,
    unit: l.line_item.unit,
    thicknessM: l.line_item.thickness_m ?? null,
    densityKgM3: l.line_item.density_kg_m3 ?? null,
    materialText: l.line_item.material_text ?? l.line_item.description,
  };
}

function toEngineLine(l: ReceiptLine, i: number): EngineLine {
  const stages: Partial<Record<Stage, number>> = {};
  for (const s of l.stages) stages[s.stage] = s.gwp_per_declared_unit;
  return {
    lineItemId: i,
    rowIndex: l.line_item.row_index,
    description: l.line_item.description,
    ...calcBasis(l),
    match: {
      // A receipt only carries included lines; recompute them as included.
      status: 'confirmed',
      confidence: l.match.confidence,
      epd: {
        source: l.epd.source,
        externalId: l.epd.external_id,
        productName: l.epd.product_name,
        declaredUnit: l.epd.declared_unit,
        declaredUnitAmount: l.epd.declared_unit_amount,
        densityKgM3: l.epd.density_kg_m3,
        stages,
      },
    },
  };
}

export function parseEnvelope(input: unknown):
  | { ok: true; envelope: ReceiptEnvelope }
  | { ok: false; error: string } {
  const r = receiptEnvelopeSchema.safeParse(input);
  if (!r.success) {
    const first = r.error.errors[0];
    return { ok: false, error: `Not a valid receipt: ${first.path.join('.')} ${first.message}` };
  }
  return { ok: true, envelope: r.data };
}

export async function verifyReceipt(envelope: ReceiptEnvelope, opts: VerifyOptions): Promise<VerifyReport> {
  const { payload } = envelope;
  const now = opts.now ?? new Date();
  const checks: VerifyCheck[] = [];

  // 1. Signature
  {
    const c: VerifyCheck = { id: 'signature', title: 'Issued by CarbonArchitect and unchanged (HMAC)', status: 'pass', issues: [], notes: [] };
    const canonical = canonicalize(payload);
    const sha = sha256Hex(canonical);
    if (!safeEqualHex(sha, envelope.sha256)) {
      c.issues.push('sha256 does not match the receipt content: the receipt was modified after it was issued');
    }
    if (!envelope.hmac) {
      c.issues.push('receipt is unsigned (free plan): its origin cannot be verified');
    } else if (!opts.secret) {
      c.status = 'skipped';
      c.notes.push('no signing secret configured on this server');
    } else if (!safeEqualHex(hmacHex(opts.secret, canonical), envelope.hmac)) {
      c.issues.push('HMAC does not match: the receipt was not issued by us or was changed');
    }
    if (c.status !== 'skipped') c.status = c.issues.length ? 'fail' : 'pass';
    checks.push(c);
  }

  // 2. Each line recomputes exactly
  {
    const c: VerifyCheck = { id: 'lines', title: 'Every kg CO₂e recomputes from quantity × factor × stage value', status: 'pass', issues: [], notes: [] };
    payload.lines.forEach((l, i) => {
      const r = computeLine(toEngineLine(l, i));
      if (!r.conversion.ok) {
        c.issues.push(`${lineLabel(l)}: conversion cannot be recomputed (${r.conversion.note})`);
        return;
      }
      if (r.conversion.factor !== l.conversion.factor) {
        c.issues.push(`${lineLabel(l)}: conversion factor ${l.conversion.factor} ≠ recomputed ${r.conversion.factor}`);
      }
      const recomputed = new Map(r.stages.map((s) => [s.stage, s.kgCo2e]));
      for (const s of l.stages) {
        // Recompute with the factor stated in the receipt so one bad factor is not reported twice.
        const expected = (calcBasis(l).quantity * l.conversion.factor * s.gwp_per_declared_unit) / l.epd.declared_unit_amount;
        const fromEngine = recomputed.get(s.stage);
        if (s.kg_co2e !== expected && s.kg_co2e !== fromEngine) {
          c.issues.push(`${lineLabel(l)} ${s.stage}: ${s.kg_co2e} kg CO₂e ≠ recomputed ${fromEngine ?? expected}`);
        }
      }
    });
    c.status = c.issues.length ? 'fail' : 'pass';
    checks.push(c);
  }

  // 3. Totals = sum of lines, D not in total
  let recomputedA1A3: number | null = null;
  {
    const c: VerifyCheck = { id: 'totals', title: 'Totals equal the sum of the lines; D is not in the total', status: 'pass', issues: [], notes: [] };
    const v = computeVariant(payload.lines.map(toEngineLine), { gfaM2: payload.project.gfa_m2 });
    recomputedA1A3 = v.totals['A1-A3'];
    const t = payload.totals;
    if (t['A1-A3'] !== v.totals['A1-A3']) c.issues.push(`A1-A3 total ${t['A1-A3']} ≠ sum of lines ${v.totals['A1-A3']}`);
    if (t['A-C_declared'] !== v.totals['A-C_declared']) {
      const withD = v.totals['A-C_declared'] + v.totals.D;
      c.issues.push(
        v.totals.D !== 0 && t['A-C_declared'] === withD
          ? `A-C total includes module D (${v.totals.D}); D must be reported separately`
          : `A-C total ${t['A-C_declared']} ≠ sum of lines ${v.totals['A-C_declared']}`
      );
    }
    if (t.D !== v.totals.D) c.issues.push(`D total ${t.D} ≠ sum of lines ${v.totals.D}`);
    if (t.per_m2 !== null && t.per_m2 !== v.totals.perM2A1A3) c.issues.push(`per m² ${t.per_m2} ≠ recomputed ${v.totals.perM2A1A3}`);
    c.status = c.issues.length ? 'fail' : 'pass';
    checks.push(c);
  }

  // 4. EPD values still match the source
  {
    const c: VerifyCheck = { id: 'epd_source', title: 'EPD values match the source and are valid', status: 'pass', issues: [], notes: [] };
    const byEpd = new Map<string, ReceiptLine[]>();
    for (const l of payload.lines) {
      const k = `${l.epd.source}|${l.epd.external_id}`;
      byEpd.set(k, [...(byEpd.get(k) ?? []), l]);
    }
    let compared = 0;
    for (const [k, lines] of byEpd) {
      const [source, externalId] = k.split('|');
      const epdName = lines[0].epd.product_name;
      const validUntil = lines[0].epd.valid_until;
      if (validUntil && new Date(validUntil) < now) {
        c.issues.push(`EPD "${epdName}" expired on ${validUntil}`);
      }
      if (!opts.lookupEpd) continue;
      let refs: EpdReference[] = [];
      try {
        // Merge references that agree (e.g. cache and live Quarry) so each issue is reported once.
        const merged = new Map<string, EpdReference>();
        for (const r of await opts.lookupEpd(source, externalId)) {
          const key = canonicalize({ s: r.stages, v: r.validUntil });
          const prev = merged.get(key);
          merged.set(key, prev ? { ...prev, origin: `${prev.origin} + ${r.origin}` as EpdReference['origin'] } : r);
        }
        refs = [...merged.values()];
      } catch (e) {
        c.notes.push(`could not look up "${epdName}": ${(e as Error).message}`);
      }
      if (!refs.length) {
        c.notes.push(`EPD "${epdName}" (${source} ${externalId}) not found in the cache or Quarry; values not compared`);
        continue;
      }
      compared++;
      for (const ref of refs) {
        if (ref.validUntil && new Date(ref.validUntil) < now && ref.validUntil !== validUntil) {
          c.issues.push(`EPD "${epdName}" expired on ${ref.validUntil} (${ref.origin})`);
        }
        for (const l of lines) {
          const inReceipt = new Map(l.stages.map((s) => [s.stage, s.gwp_per_declared_unit]));
          const scope = payload.stage_scope === 'A1-A3' ? (['A1-A3'] as const) : STAGES;
          for (const stage of scope) {
            const refV = ref.stages[stage];
            const recV = inReceipt.get(stage);
            if (refV !== undefined && recV === undefined) {
              c.issues.push(`${lineLabel(l)}: stage ${stage} is declared in EPD "${epdName}" (${refV}, ${ref.origin}) but missing from the receipt`);
            } else if (refV === undefined && recV !== undefined) {
              c.issues.push(`${lineLabel(l)}: stage ${stage} = ${recV} is not declared in EPD "${epdName}" (${ref.origin})`);
            } else if (refV !== undefined && recV !== undefined && refV !== recV) {
              c.issues.push(`${lineLabel(l)}: ${stage} value ${recV} differs from EPD "${epdName}" value ${refV} (${ref.origin})`);
            }
          }
        }
      }
    }
    if (!opts.lookupEpd) c.notes.push('EPD lookup not available; only validity dates checked');
    else c.notes.push(`${compared} of ${byEpd.size} EPDs compared`);
    c.status = c.issues.length ? 'fail' : 'pass';
    checks.push(c);
  }

  // 5. Stage coverage
  {
    const c: VerifyCheck = { id: 'coverage', title: 'Stage coverage', status: 'pass', issues: [], notes: [] };
    for (const l of payload.lines) {
      if (!l.stages.some((s) => s.stage === 'A1-A3')) c.issues.push(`${lineLabel(l)}: A1-A3 missing`);
    }
    const optional = STAGES.filter((s) => s !== 'A1-A3' && s !== 'D');
    for (const stage of optional) {
      const missing = payload.lines.filter((l) => !l.stages.some((s) => s.stage === stage)).length;
      if (missing === payload.lines.length) c.notes.push(`${stage}: not declared on any line`);
      else if (missing > 0) c.notes.push(`${stage}: not declared on ${missing} of ${payload.lines.length} lines`);
    }
    if (payload.excluded_lines.length) {
      c.notes.push(`${payload.excluded_lines.length} line(s) excluded from the totals by the issuer (listed in the receipt)`);
    }
    c.status = c.issues.length ? 'fail' : c.notes.length ? 'warn' : 'pass';
    checks.push(c);
  }

  // 6. Bill of quantities
  {
    const c: VerifyCheck = { id: 'boq', title: 'Quantities match the bill of quantities', status: 'skipped', issues: [], notes: [] };
    if (opts.boqRows && opts.boqRows.length) {
      const byRow = new Map(opts.boqRows.map((r) => [r.rowIndex, r]));
      for (const l of payload.lines) {
        const r = byRow.get(l.line_item.row_index);
        if (!r) {
          c.issues.push(`${lineLabel(l)}: row not found in the uploaded bill of quantities`);
        } else if (r.unit !== l.line_item.unit || r.quantity !== l.line_item.quantity) {
          c.issues.push(`${lineLabel(l)}: receipt says ${l.line_item.quantity} ${l.line_item.unit}, bill of quantities says ${r.quantity} ${r.unit}`);
        }
      }
      c.status = c.issues.length ? 'fail' : 'pass';
    } else {
      c.notes.push('no bill of quantities uploaded');
    }
    checks.push(c);
  }

  const issueCount = checks.reduce((a, c) => a + c.issues.length, 0);
  return {
    verified: issueCount === 0 && checks.every((c) => c.status !== 'fail'),
    issueCount,
    checks,
    summary: {
      lines: payload.lines.length,
      totalA1A3: recomputedA1A3,
      project: payload.project.name,
      variant: payload.variant.name,
    },
  };
}
