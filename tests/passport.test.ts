import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { computeVariant } from '@/lib/calc/engine';
import { parseBoq } from '@/lib/import/boq';
import { extractGeometry, parseIfc } from '@/lib/import/ifc';
import { signPayload } from '@/lib/receipt/canonical';
import { buildReceiptPayload, type ReceiptLine, type ReceiptPayload } from '@/lib/receipt/receipt';
import { elementShares, passportFilename, passportFromReceipt, PASSPORT_PSET, type PassportElement } from '@/lib/passport/passport';
import { ifcGuidFromSeed, readCarbonPassport, stepReal, stepString, writeCarbonPassport } from '@/lib/passport/ifc-passport';
import { concreteVariantLines } from './helpers';

const IFC_PATH = 'data/hackathon/Stavba_M_A_beton.ifc';

/** Receipt of the concrete variant, with each line linked to its BOQ GlobalId (as createReceipt does). */
async function concreteReceipt() {
  const boq = await parseBoq(readFileSync('data/hackathon/popis_Stavba_M_A_beton.xlsx'));
  const result = computeVariant(await concreteVariantLines(), { gfaM2: 320 });
  const payload = buildReceiptPayload(result, {
    generatedAt: '2026-11-13T12:00:00.000Z',
    signed: false,
    project: { name: 'Stavba M', gfaM2: 320 },
    variant: { name: 'A beton', boqFilename: 'popis_Stavba_M_A_beton.xlsx', ifcFilename: 'Stavba_M_A_beton.ifc' },
    lineExtras: new Map(boq.items.map((it, i) => [i + 1, { code: null, ifcGlobalIds: it.ifcGlobalId ? [it.ifcGlobalId] : [] }])),
  });
  const { sha256 } = signPayload(payload, null);
  return { payload, sha256 };
}

const kgOf = (lines: ReceiptLine[], pick: (stage: string) => boolean) =>
  lines.flatMap((l) => l.stages.filter((s) => pick(s.stage)).map((s) => s.kg_co2e));

function line(guids: string[], stages: [string, number][], epd: Partial<ReceiptLine['epd']> = {}, confidence = 0.9): ReceiptLine {
  return {
    line_item: { row_index: 1, description: 'x', quantity: 1, unit: 'm3' },
    ifc_global_ids: guids,
    epd: {
      source: 'quarry',
      external_id: '1:1',
      product_name: 'Beton',
      declared_unit: 'm3',
      declared_unit_amount: 1,
      density_kg_m3: null,
      valid_until: null,
      source_url: null,
      pdf_page: null,
      ...epd,
    },
    conversion: { factor: 1, note: '' },
    stages: stages.map(([stage, kg]) => ({ stage: stage as ReceiptLine['stages'][number]['stage'], gwp_per_declared_unit: kg, kg_co2e: kg })),
    match: { status: 'auto', confidence },
  };
}

function payloadOf(lines: ReceiptLine[]): ReceiptPayload {
  return {
    schema: 'carbonproof.receipt/1',
    calc_version: '1.1.0',
    generated_at: '2026-11-13T12:00:00.000Z',
    project: { name: 'p', gfa_m2: null },
    variant: { name: 'v', boq_filename: null, ifc_filename: null },
    lines,
    totals: { 'A1-A3': 0, 'A-C_declared': 0, D: 0, per_m2: null },
    excluded_lines: [],
  };
}

describe('passportFromReceipt', () => {
  it('sums every receipt line of an element; A–C excludes D; D is separate', () => {
    const p = passportFromReceipt(
      payloadOf([
        line(['G1'], [['A1-A3', 10], ['C3', 2], ['D', -4]], { product_name: 'Beton', source_url: 'https://a' }, 0.9),
        line(['G1'], [['A1-A3', 5], ['A4', 1]], { product_name: 'Jeklo', external_id: '2:2' }, 0.75),
        line(['G2'], [['A1-A3', 3]]),
      ]),
      'abc'
    );
    expect(p.map((e) => e.globalId)).toEqual(['G1', 'G2']);
    const [g1, g2] = p;
    expect(g1).toMatchObject({
      gwpA1A3: 15,
      gwpAC: 18,
      gwpD: -4,
      epdName: 'Beton; Jeklo',
      epdSource: 'quarry 1:1; quarry 2:2',
      epdUrl: 'https://a',
      matchConfidence: 0.75,
      receiptSha256: 'abc',
      calcVersion: '1.1.0',
      lines: 2,
    });
    expect(g2).toMatchObject({ gwpA1A3: 3, gwpAC: 3, gwpD: null, epdUrl: null });
  });

  it('splits a line linked to several elements by volume, then area, then count; parts sum back exactly', () => {
    const sizes = new Map([
      ['A', { volumeM3: 1, areaM2: 1 }],
      ['B', { volumeM3: 3, areaM2: 1 }],
      ['C', { volumeM3: null, areaM2: 2 }],
    ]);
    expect(elementShares(['A', 'B'], sizes)).toEqual([0.25, 0.75]);
    expect(elementShares(['A', 'C'], sizes)).toEqual([1 / 3, 2 / 3]);
    expect(elementShares(['A', 'X'], sizes)).toEqual([0.5, 0.5]);
    const p = passportFromReceipt(payloadOf([line(['A', 'B', 'C'], [['A1-A3', 0.1 + 0.2]])]), 's', sizes);
    expect(p.reduce((a, e) => a + e.gwpA1A3!, 0)).toBe(0.1 + 0.2);
  });

  it('matches the receipt totals on the concrete variant', async () => {
    const { payload, sha256 } = await concreteReceipt();
    const p = passportFromReceipt(payload, sha256);
    expect(p.length).toBe(21); // elements with a confirmed fixture EPD (concrete, rebar, EPS, screed)
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    expect(sum(p.map((e) => e.gwpA1A3 ?? 0))).toBeCloseTo(payload.totals['A1-A3'], 6);
    expect(sum(p.map((e) => e.gwpD ?? 0))).toBeCloseTo(payload.totals.D, 6);
    for (const e of p) {
      const own = payload.lines.filter((l) => l.ifc_global_ids.includes(e.globalId));
      expect(e.lines).toBe(own.length);
      expect(e.gwpA1A3).toBe(sum(kgOf(own, (s) => s === 'A1-A3')));
    }
  });
});

describe('STEP literals', () => {
  it('writes reals with a decimal point at full precision', () => {
    expect(stepReal(123)).toBe('123.');
    expect(stepReal(-0.5)).toBe('-0.5');
    expect(stepReal(1e-7)).toBe('1.E-7');
    expect(stepReal(1.5e21)).toBe('1.5E+21');
    expect(() => stepReal(NaN)).toThrow();
  });
  it('escapes quotes, backslashes and non-ASCII', () => {
    expect(stepString("it's")).toBe("'it''s'");
    expect(stepString('a\\b')).toBe("'a\\\\b'");
    expect(stepString('Opečni zid')).toBe("'Ope\\X2\\010D\\X0\\ni zid'");
  });
  it('makes valid, deterministic IFC GlobalIds', () => {
    const g = ifcGuidFromSeed('x');
    expect(g).toMatch(/^[0-3][0-9A-Za-z_$]{21}$/);
    expect(ifcGuidFromSeed('x')).toBe(g);
    expect(ifcGuidFromSeed('y')).not.toBe(g);
  });
  it('names the download <variant>_carbon.ifc', () => {
    expect(passportFilename('A beton')).toBe('A_beton_carbon.ifc');
    expect(passportFilename('Opečna / varianta')).toBe('Opecna_varianta_carbon.ifc');
    expect(passportFilename('***')).toBe('variant_carbon.ifc');
  });
});

describe('writeCarbonPassport (Stavba_M_A_beton.ifc)', () => {
  const original = new Uint8Array(readFileSync(IFC_PATH));

  async function exported() {
    const { payload, sha256 } = await concreteReceipt();
    const passport = passportFromReceipt(payload, sha256);
    return { passport, sha256, ...(await writeCarbonPassport(original, passport)) };
  }

  it('re-opened file has the exact property values of the receipt', async () => {
    const { passport, data, written, missing, sha256 } = await exported();
    expect(missing).toEqual([]);
    expect(written).toBe(passport.length);
    const back = await readCarbonPassport(data);
    expect(back.size).toBe(passport.length);
    for (const e of passport) {
      const v = back.get(e.globalId)!;
      expect(v, e.globalId).toBeDefined();
      expect(v.GWP_A1A3).toBe(e.gwpA1A3);
      expect(v.GWP_A_C).toBe(e.gwpAC);
      if (e.gwpD === null) expect(v.GWP_D).toBeUndefined();
      else expect(v.GWP_D).toBe(e.gwpD);
      expect(v.EPD_Name).toBe(e.epdName);
      expect(v.EPD_Source).toBe(e.epdSource);
      if (e.epdUrl === null) expect(v.EPD_Url).toBeUndefined();
      else expect(v.EPD_Url).toBe(e.epdUrl);
      expect(v.MatchConfidence).toBe(e.matchConfidence);
      expect(v.ReceiptSha256).toBe(sha256);
      expect(v.CalcVersion).toBe('1.1.0');
    }
  });

  it('round-trips quotes and non-ASCII text', async () => {
    const guid = (await parseIfc(original)).elements[0].globalId;
    const e: PassportElement = {
      globalId: guid,
      gwpA1A3: 0.1 + 0.2,
      gwpAC: 1e-7,
      gwpD: -12345.678,
      epdName: "Opečni blok 'Porotherm'; Les",
      epdSource: 'soda4lca abc',
      epdUrl: 'https://example.org/epd?id=1&x=2',
      matchConfidence: 0.55,
      receiptSha256: 'f'.repeat(64),
      calcVersion: '1.1.0',
      lines: 1,
    };
    const { data } = await writeCarbonPassport(original, [e]);
    const v = (await readCarbonPassport(data)).get(guid)!;
    expect(v).toEqual({
      GWP_A1A3: 0.1 + 0.2,
      GWP_A_C: 1e-7,
      GWP_D: -12345.678,
      EPD_Name: "Opečni blok 'Porotherm'; Les",
      EPD_Source: 'soda4lca abc',
      EPD_Url: 'https://example.org/epd?id=1&x=2',
      MatchConfidence: 0.55,
      ReceiptSha256: 'f'.repeat(64),
      CalcVersion: '1.1.0',
    });
  });

  it('leaves geometry unchanged: original bytes kept, same meshes and entity counts', async () => {
    const { data, written } = await exported();
    const before = Buffer.from(original).toString('latin1');
    const after = Buffer.from(data).toString('latin1');
    // every original byte up to the DATA section's ENDSEC is kept verbatim; only new lines follow
    const end = before.lastIndexOf('ENDSEC;');
    expect(after.startsWith(before.slice(0, end))).toBe(true);
    expect(after.endsWith(before.slice(end))).toBe(true);
    const added = after.slice(end, after.length - (before.length - end)).split(/\r\n/).filter(Boolean);
    expect(added.every((l) => /^#\d+=IFC(PROPERTYSINGLEVALUE|PROPERTYSET|RELDEFINESBYPROPERTIES)\(/.test(l))).toBe(true);

    expect(await extractGeometry(data)).toEqual(await extractGeometry(original));
    const [a, b] = [await parseIfc(original), await parseIfc(data)];
    expect(b.elements).toEqual(a.elements);
    expect(b.entityCounts).toEqual({ ...a.entityCounts, IfcPropertySet: a.entityCounts.IfcPropertySet + written });
  });

  it('is deterministic and adds no property set when nothing matches', async () => {
    const one = await exported();
    const two = await exported();
    expect(Buffer.from(one.data).equals(Buffer.from(two.data))).toBe(true);
    const none = await writeCarbonPassport(original, [{ ...one.passport[0], globalId: 'not-in-model' }]);
    expect(none.written).toBe(0);
    expect(none.missing).toEqual(['not-in-model']);
    expect(none.data).toBe(original);
    expect(PASSPORT_PSET).toBe('Pset_CarbonArchitect');
  });
});
