import { z } from 'zod';
import { MAX_PLAUSIBLE_KG_CO2E_PER_KG, type Stage } from '@/lib/calc/engine';
import { normalizeUnit } from '@/lib/calc/units';
import { countryCode, extractSplit, extractStages, parseStandard, splitConsistency, type NormalizedEpd } from '@/lib/quarry/normalize';
import type { EpdStandard } from '@/lib/db/schema';
import { currentQualityFlags, todayIso } from '@/lib/epd/quality';

/**
 * Turns a soda4LCA process dataset (ILCD + EPD extension, `?format=json`) plus its
 * reference flow dataset into one `epds` row + `epd_stage_values` rows, the same
 * shape the Quarry normalizer produces. Built from the real responses in
 * data/fixtures/soda4lca (see scripts/soda4lca-probe.mts).
 * Never invents values: "ND"/"MND"/empty modules stay undeclared.
 */

const langString = z.object({ value: z.string().optional(), lang: z.string().optional() }).passthrough();
const langStrings = z.array(langString).default([]);

const ref = z
  .object({
    shortDescription: langStrings.optional(),
    refObjectId: z.string().optional(),
    version: z.string().optional(),
    type: z.string().optional(),
  })
  .passthrough();

const anyEntry = z
  .object({
    module: z.string().optional(),
    scenario: z.string().optional(),
    value: z.unknown().optional(),
    name: z.string().optional(),
  })
  .passthrough();

const other = z.object({ anies: z.array(anyEntry).default([]) }).partial().passthrough();

export const soda4lcaProcessSchema = z
  .object({
    processInformation: z
      .object({
        dataSetInformation: z
          .object({
            UUID: z.string(),
            name: z.object({ baseName: langStrings }).partial().passthrough().optional(),
            classificationInformation: z
              .object({
                classification: z
                  .array(
                    z
                      .object({
                        name: z.string().optional(),
                        class: z.array(z.object({ value: z.string().optional(), level: z.number().optional() }).passthrough()).default([]),
                      })
                      .passthrough()
                  )
                  .default([]),
              })
              .partial()
              .passthrough()
              .optional(),
          })
          .passthrough(),
        quantitativeReference: z.object({ referenceToReferenceFlow: z.array(z.number()).default([]) }).partial().passthrough().optional(),
        time: z
          .object({ dataSetValidUntil: z.number().optional(), referenceYear: z.number().optional(), other: other.optional() })
          .passthrough()
          .optional(),
        geography: z
          .object({ locationOfOperationSupplyOrProduction: z.object({ location: z.string().optional() }).passthrough().optional() })
          .passthrough()
          .optional(),
      })
      .passthrough(),
    modellingAndValidation: z
      .object({
        LCIMethodAndAllocation: z.object({ typeOfDataSet: z.string().optional(), other: other.optional() }).passthrough().optional(),
        complianceDeclarations: z
          .object({ compliance: z.array(z.object({ referenceToComplianceSystem: ref.optional() }).passthrough()).default([]) })
          .partial()
          .passthrough()
          .optional(),
      })
      .passthrough()
      .optional(),
    administrativeInformation: z
      .object({
        publicationAndOwnership: z
          .object({
            dataSetVersion: z.string().optional(),
            registrationNumber: z.string().optional(),
            referenceToOwnershipOfDataSet: ref.optional(),
            referenceToRegistrationAuthority: ref.optional(),
          })
          .passthrough()
          .optional(),
      })
      .passthrough()
      .optional(),
    exchanges: z
      .object({
        exchange: z
          .array(
            z
              .object({
                dataSetInternalID: z.number().optional(),
                referenceToFlowDataSet: ref.optional(),
                meanAmount: z.number().optional(),
                resultingAmount: z.number().optional(),
              })
              .passthrough()
          )
          .default([]),
      })
      .partial()
      .optional(),
    LCIAResults: z
      .object({
        LCIAResult: z
          .array(z.object({ referenceToLCIAMethodDataSet: ref, other: other.optional() }).passthrough())
          .default([]),
      })
      .partial()
      .optional(),
  })
  .passthrough();
export type Soda4lcaProcess = z.infer<typeof soda4lcaProcessSchema>;

export const soda4lcaFlowSchema = z
  .object({
    flowInformation: z
      .object({
        dataSetInformation: z.object({ UUID: z.string().optional() }).passthrough().optional(),
        quantitativeReference: z.object({ referenceToReferenceFlowProperty: z.number().optional() }).passthrough().optional(),
      })
      .passthrough()
      .optional(),
    flowProperties: z
      .object({
        flowProperty: z
          .array(
            z
              .object({
                referenceToFlowPropertyDataSet: ref,
                meanValue: z.number().optional(),
                dataSetInternalID: z.number().optional(),
              })
              .passthrough()
          )
          .default([]),
      })
      .partial()
      .optional(),
  })
  .passthrough();
export type Soda4lcaFlow = z.infer<typeof soda4lcaFlowSchema>;

/** `GET /processes?search=true&format=json` list item. */
export const soda4lcaSearchItemSchema = z
  .object({
    uuid: z.string(),
    version: z.string().optional(),
    name: z.string().default(''),
    geo: z.string().nullish(),
    classific: z.string().nullish(),
    owner: z.string().nullish(),
    validUntil: z.number().nullish(),
    type: z.string().nullish(),
    subType: z.string().nullish(),
    regNo: z.string().nullish(),
  })
  .passthrough();
export const soda4lcaSearchSchema = z.object({
  totalCount: z.number().optional(),
  data: z.array(soda4lcaSearchItemSchema).default([]),
});
export type Soda4lcaSearchItem = z.infer<typeof soda4lcaSearchItemSchema>;
export type Soda4lcaSearch = z.infer<typeof soda4lcaSearchSchema>;

export type Soda4lcaNormalizedEpd = Omit<NormalizedEpd, 'epd'> & {
  epd: Omit<NormalizedEpd['epd'], 'source'> & { source: 'soda4lca' };
};

/**
 * Standard ILCD flow property UUIDs → canonical unit. The flow-property endpoint of
 * public nodes can be closed (data.environdec.com answers 403), so the reference
 * unit is read from these well-known ids rather than fetched.
 */
export const ILCD_FLOW_PROPERTY_UNITS: Record<string, string> = {
  '93a60a56-a3c8-11da-a746-0800200b9a66': 'kg', // Mass
  '93a60a56-a3c8-22da-a746-0800200c9a66': 'm3', // Volume
  '93a60a56-a3c8-19da-a746-0800200c9a66': 'm2', // Area
  '838aaa23-0117-11db-92e3-0800200c9a66': 'm', // Length
  '01846770-4cfe-4a25-8ad9-919d8d378345': 'pcs', // Number of items
};
const MASS = '93a60a56-a3c8-11da-a746-0800200b9a66';
const VOLUME = '93a60a56-a3c8-22da-a746-0800200c9a66';

/** LCIA method UUIDs for GWP-total seen on soda4LCA nodes (EN 15804+A2), and EN 15804+A1 GWP. */
const GWP_TOTAL_IDS = new Set(['6a37f984-a4b3-458a-a20a-64418c145fa2', 'a7ea142a-9749-11ed-a8fc-0242ac120002']);
const GWP_A1_IDS = new Set(['77e416eb-a363-4258-a04e-171d843a6460']);

const NOT_DECLARED = /^(nd|mnd|nr|na|n\/a|-|–|)$/i;
const DENSITY_MIN = 5;
const DENSITY_MAX = 25000;

function pickLang(xs: z.infer<typeof langStrings> | undefined): string | null {
  if (!xs?.length) return null;
  const by = (l: string) => xs.find((x) => x.lang === l && x.value?.trim())?.value?.trim();
  return by('en') ?? by('de') ?? xs.find((x) => x.value?.trim())?.value?.trim() ?? null;
}

function methodName(r: { referenceToLCIAMethodDataSet: z.infer<typeof ref> }) {
  return pickLang(r.referenceToLCIAMethodDataSet.shortDescription) ?? '';
}

type LciaResult = NonNullable<NonNullable<Soda4lcaProcess['LCIAResults']>['LCIAResult']>[number];

/** Finds the GWP-total indicator (EN 15804+A2), falling back to the single GWP of EN 15804+A1. */
export function pickGwpResult(p: Soda4lcaProcess): { result: LciaResult; method: 'A2' | 'A1' } | null {
  const results = p.LCIAResults?.LCIAResult ?? [];
  const total = results.find(
    (r) => GWP_TOTAL_IDS.has(r.referenceToLCIAMethodDataSet.refObjectId ?? '') || /gwp[-\s]?total/i.test(methodName(r))
  );
  if (total) return { result: total, method: 'A2' };
  const a1 = results.find(
    (r) => GWP_A1_IDS.has(r.referenceToLCIAMethodDataSet.refObjectId ?? '') || /^global warming potential \(gwp\)$/i.test(methodName(r).trim())
  );
  return a1 ? { result: a1, method: 'A1' } : null;
}

/** GWP split indicators (EN 15804+A2), found by name: their UUIDs differ between datasets too. */
export function pickGwpSplitResults(p: Soda4lcaProcess): { fossil: LciaResult | null; biogenic: LciaResult | null; luluc: LciaResult | null } {
  const results = p.LCIAResults?.LCIAResult ?? [];
  const by = (re: RegExp) => results.find((r) => re.test(methodName(r))) ?? null;
  return { fossil: by(/gwp[-\s]?fossil/i), biogenic: by(/gwp[-\s]?biogenic/i), luluc: by(/gwp[-\s]?luluc/i) };
}

/** EN 15804 version from the compliance declarations, else from which GWP indicator the dataset uses. */
export function readStandard(p: Soda4lcaProcess, gwpMethod: 'A1' | 'A2'): EpdStandard {
  for (const c of p.modellingAndValidation?.complianceDeclarations?.compliance ?? []) {
    const s = parseStandard(pickLang(c.referenceToComplianceSystem?.shortDescription));
    if (s) return s;
  }
  return gwpMethod === 'A1' ? 'EN 15804+A1' : 'EN 15804+A2';
}

/** ISO date (UTC) of `publicationDateOfEPD` (epoch ms in the EPD extension). */
export function readPublicationDate(p: Soda4lcaProcess): string | null {
  const v = (p.processInformation.time?.other?.anies ?? []).find((a) => a.name === 'publicationDateOfEPD')?.value;
  const ms = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null;
  if (ms === null || !Number.isFinite(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10);
}

/** Reads per-module values of one LCIA result; `scenario` becomes `MODULE:scenario` like Quarry keys. */
export function readModuleValues(r: LciaResult): { values: Record<string, number>; unit: string | null; parseErrors: string[] } {
  const values: Record<string, number> = {};
  const parseErrors: string[] = [];
  let unit: string | null = null;
  for (const a of r.other?.anies ?? []) {
    if (a.name === 'referenceToUnitGroupDataSet') {
      const v = ref.safeParse(a.value);
      if (v.success) unit = pickLang(v.data.shortDescription) ?? (v.data.shortDescription?.[0]?.value ?? null);
      continue;
    }
    if (!a.module) continue;
    const raw = typeof a.value === 'number' ? String(a.value) : typeof a.value === 'string' ? a.value.trim() : '';
    if (NOT_DECLARED.test(raw)) continue;
    const n = Number(raw.replace(',', '.'));
    if (!Number.isFinite(n)) {
      parseErrors.push(`${a.module}: "${raw}"`);
      continue;
    }
    values[a.scenario ? `${a.module}:${a.scenario}` : a.module] = n;
  }
  return { values, unit, parseErrors };
}

/** Reference flow: declared amount and unit, plus density when the flow declares both mass and volume. */
export function readDeclaredUnit(p: Soda4lcaProcess, flow: Soda4lcaFlow | null) {
  const notes: string[] = [];
  const flags: string[] = [];
  const refId = p.processInformation.quantitativeReference?.referenceToReferenceFlow?.[0];
  const exchanges = p.exchanges?.exchange ?? [];
  const exchange = exchanges.find((e) => e.dataSetInternalID === refId) ?? null;
  const exchangeAmount = exchange?.meanAmount ?? exchange?.resultingAmount ?? null;

  const props = flow?.flowProperties?.flowProperty ?? [];
  const refPropId = flow?.flowInformation?.quantitativeReference?.referenceToReferenceFlowProperty;
  const refProp = props.find((x) => x.dataSetInternalID === refPropId) ?? (props.length === 1 ? props[0] : undefined);
  const unit = refProp ? ILCD_FLOW_PROPERTY_UNITS[refProp.referenceToFlowPropertyDataSet.refObjectId ?? ''] ?? null : null;

  let amount = 1;
  if (exchangeAmount && exchangeAmount > 0) {
    const propValue = refProp?.meanValue && refProp.meanValue > 0 ? refProp.meanValue : 1;
    amount = exchangeAmount * propValue;
    if (propValue !== 1) notes.push(`declared amount = reference exchange ${exchangeAmount} × flow property value ${propValue}`);
  } else {
    notes.push('declared unit amount missing, assumed 1');
  }
  if (!flow) {
    flags.push('declared_unit_unsupported');
    notes.push('reference flow dataset not available; declared unit unknown');
  } else if (!unit) {
    flags.push('declared_unit_unsupported');
    notes.push(`reference flow property ${refProp?.referenceToFlowPropertyDataSet.refObjectId ?? '?'} is not a known ILCD unit`);
  }

  const mass = props.find((x) => x.referenceToFlowPropertyDataSet.refObjectId === MASS)?.meanValue;
  const volume = props.find((x) => x.referenceToFlowPropertyDataSet.refObjectId === VOLUME)?.meanValue;
  let density: number | null = null;
  if (mass && volume && mass > 0 && volume > 0) {
    const d = mass / volume;
    if (d < DENSITY_MIN || d > DENSITY_MAX) {
      flags.push('density_implausible');
      notes.push(`density ${d} kg/m3 from the flow properties is implausible and was ignored`);
    } else {
      density = d;
    }
  }
  return { unit: unit ?? 'unknown', amount, density, notes, flags, exchange };
}

function nodeRoot(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '').replace(/\/resource(\/.*)?$/, '');
}

export function soda4lcaExternalId(uuid: string, version: string | null | undefined): string {
  return version ? `${uuid}:${version}` : uuid;
}

export type NormalizeSoda4lcaInput = { process: unknown; flow: unknown | null; baseUrl?: string | null };

/** Returns null when the dataset has no GWP-total (or EN 15804+A1 GWP) values. */
export function normalizeSoda4lcaProcess(input: NormalizeSoda4lcaInput): Soda4lcaNormalizedEpd | null {
  const p = soda4lcaProcessSchema.parse(input.process);
  const flow = input.flow ? soda4lcaFlowSchema.parse(input.flow) : null;
  const gwp = pickGwpResult(p);
  if (!gwp) return null;
  const { values, unit: gwpUnit, parseErrors } = readModuleValues(gwp.result);
  const { stages, keys, notes, flags } = extractStages(values);
  if (Object.keys(stages).length === 0) return null;

  const splitResults = pickGwpSplitResults(p);
  const splitValues = (r: LciaResult | null) => (r ? readModuleValues(r).values : null);
  const split =
    gwp.method === 'A2'
      ? extractSplit(keys, { fossil: splitValues(splitResults.fossil), biogenic: splitValues(splitResults.biogenic), luluc: splitValues(splitResults.luluc) })
      : {};
  const standard = readStandard(p, gwp.method);
  if (!Object.keys(split).length && gwp.method === 'A2') flags.push('no_gwp_split');
  const consistency = splitConsistency(stages, split);
  flags.push(...consistency.flags);
  notes.push(...consistency.notes);

  const info = p.processInformation.dataSetInformation;
  const uuid = info.UUID;
  const pub = p.administrativeInformation?.publicationAndOwnership;
  const version = pub?.dataSetVersion ?? null;

  const du = readDeclaredUnit(p, flow);
  notes.push(...du.notes);
  flags.push(...du.flags);
  const declaredUnit = normalizeUnit(du.unit) ?? du.unit;

  if (gwp.method === 'A1') {
    flags.push('en15804_a1');
    notes.push('EN 15804+A1 dataset: "GWP" used as GWP-total');
  }
  if (parseErrors.length) {
    flags.push('parse_errors');
    notes.push(`unparsed values: ${parseErrors.join(', ')}`);
  }

  const validYear = p.processInformation.time?.dataSetValidUntil ?? null;
  let validUntil: string | null = null;
  if (validYear) {
    validUntil = `${validYear}-12-31`;
    notes.push(`valid until ${validYear} (ILCD states the year only; end of year used)`);
  } else {
    flags.push('validity_unknown');
  }

  const subType =
    (p.modellingAndValidation?.LCIMethodAndAllocation?.other?.anies ?? []).find((a) => a.name === 'subType')?.value ?? null;
  const dataType = (typeof subType === 'string' ? subType : p.modellingAndValidation?.LCIMethodAndAllocation?.typeOfDataSet ?? '').toLowerCase();
  if (dataType.includes('average')) flags.push('link_average');
  else if (dataType.includes('generic') || dataType.includes('template')) flags.push('generic_dataset');
  else if (dataType.includes('representative')) flags.push('representative_dataset');

  if (stages['A1-A3'] === undefined) flags.push('no_a1a3');
  const massPerDu = declaredUnit === 'kg' ? du.amount : declaredUnit === 't' ? du.amount * 1000 : null;
  if (massPerDu && stages['A1-A3'] !== undefined && Math.abs(stages['A1-A3'] / massPerDu) > MAX_PLAUSIBLE_KG_CO2E_PER_KG) {
    flags.push('gwp_implausible');
    notes.push(`A1-A3 ${stages['A1-A3']} per ${du.amount} ${declaredUnit} is above ${MAX_PLAUSIBLE_KG_CO2E_PER_KG} kg CO2e/kg; the declared unit is probably wrong in the source`);
  }

  const classes = (info.classificationInformation?.classification ?? [])[0]?.class ?? [];
  const category =
    [...classes]
      .sort((a, b) => (a.level ?? 0) - (b.level ?? 0))
      .map((c) => c.value?.trim())
      .filter(Boolean)
      .join(' / ') || null;

  const sourceUrl = input.baseUrl
    ? `${nodeRoot(input.baseUrl)}/datasetdetail/process.xhtml?uuid=${encodeURIComponent(uuid)}${version ? `&version=${encodeURIComponent(version)}` : ''}`
    : null;

  return {
    epd: {
      source: 'soda4lca',
      externalId: soda4lcaExternalId(uuid, version),
      productName: pickLang(info.name?.baseName) ?? uuid,
      manufacturer: pickLang(pub?.referenceToOwnershipOfDataSet?.shortDescription),
      // ILCD has no manufacturer country; the production location is the closest (null for RER, GLO …)
      manufacturerCountry: countryCode(p.processInformation.geography?.locationOfOperationSupplyOrProduction?.location),
      category,
      declaredUnit,
      declaredUnitAmount: du.amount,
      densityKgM3: du.density,
      validUntil,
      sourceUrl,
      pdfPage: null,
      documentCode: pub?.registrationNumber?.trim() || null,
      scheme: pickLang(pub?.referenceToRegistrationAuthority?.shortDescription),
      standard,
      referenceYear: p.processInformation.time?.referenceYear ?? null,
      publicationDate: readPublicationDate(p),
      qualityFlags: [...new Set(flags)].sort(),
      rawJson: {
        soda4lca_uuid: uuid,
        soda4lca_version: version,
        node: input.baseUrl ? nodeRoot(input.baseUrl) : null,
        gwp_method: gwp.result.referenceToLCIAMethodDataSet.refObjectId ?? null,
        gwp_method_name: methodName(gwp.result),
        gwp_unit: gwpUnit,
        gwp_values: values,
        gwp_split_values: {
          fossil: splitValues(splitResults.fossil),
          biogenic: splitValues(splitResults.biogenic),
          luluc: splitValues(splitResults.luluc),
        },
        reference_flow: du.exchange?.referenceToFlowDataSet?.refObjectId ?? null,
        location: p.processInformation.geography?.locationOfOperationSupplyOrProduction?.location ?? null,
        data_type: dataType || null,
        notes,
      },
    },
    stages: stages as Partial<Record<Stage, number>>,
    split,
    notes,
  };
}

/** Compact candidate summary for the matching prompt (same fields as the Quarry summary). */
export function summarizeSoda4lcaCandidate(n: Soda4lcaNormalizedEpd, item?: Soda4lcaSearchItem) {
  const raw = n.epd.rawJson as { location?: string | null };
  return {
    id: `soda4lca:${n.epd.externalId}`,
    name: n.epd.productName,
    manufacturer: n.epd.manufacturer,
    country: item?.geo ?? raw.location ?? null,
    category: n.epd.category,
    description: null,
    declared_unit: `${n.epd.declaredUnitAmount} ${n.epd.declaredUnit}`,
    density_kg_m3: n.epd.densityKgM3,
    stages: Object.keys(n.stages),
    a1a3_gwp: n.stages['A1-A3'] ?? null,
    valid_until: n.epd.validUntil,
    scheme: n.epd.scheme,
    standard: n.epd.standard,
    quality_flags: currentQualityFlags(n.epd.qualityFlags, n.epd.validUntil, todayIso()),
  };
}
