/**
 * EU Taxonomy pre-assessment (#47) for activity 7.1 "Construction of new buildings".
 * Deterministic rules on entered values and the existing LCA. Missing data is never assumed to
 * comply. The result is a preliminary self-check, not a verification of legal compliance.
 */
import { num, str, yes } from './inputs';
import type { CheckStatus, ProjectContext, Scenario } from './types';

export const TAXONOMY_VERSION = {
  ruleset: 'eu-taxonomy-7.1/v1',
  regulation: 'Regulation (EU) 2020/852 (Taxonomy Regulation)',
  delegatedAct: 'Commission Delegated Regulation (EU) 2021/2139 (Climate Delegated Act), Annex I, Section 7.1 Construction of new buildings',
  amendments: 'Text as amended by Commission Delegated Regulation (EU) 2023/2485',
  objective: 'Substantial contribution to climate change mitigation, with DNSH to the other five objectives',
  url: 'https://eur-lex.europa.eu/eli/reg_del/2021/2139/oj',
} as const;

export const LARGE_BUILDING_M2 = 5000;
export const PED_MARGIN = 0.1;
/** Annex I 7.1, DNSH (3) water: maximum flow rates / flush volumes. */
export const WATER_LIMITS = [
  { key: 'tax.water_tap', label: 'Taps', limit: 6, unit: 'l/min' },
  { key: 'tax.water_shower', label: 'Showers', limit: 8, unit: 'l/min' },
  { key: 'tax.water_wc_full', label: 'WC full flush', limit: 6, unit: 'l' },
  { key: 'tax.water_wc_avg', label: 'WC average flush', limit: 3.5, unit: 'l' },
  { key: 'tax.water_urinal', label: 'Urinal flush', limit: 1, unit: 'l' },
] as const;
export const CDW_TARGET_PCT = 70;

export type TaxGroup = 'eligibility' | 'sc' | 'dnsh' | 'ms';
export const TAX_GROUP_LABELS: Record<TaxGroup, string> = {
  eligibility: 'Eligibility',
  sc: 'Substantial contribution: climate change mitigation',
  dnsh: 'Do no significant harm (DNSH)',
  ms: 'Minimum safeguards',
};

export type TaxCheck = {
  id: string;
  group: TaxGroup;
  title: string;
  requirement: string;
  status: CheckStatus;
  /** Why this status, with the values used */
  detail: string;
  /** Why the evidence is needed (shown for missing data) */
  why: string;
  /** Documents that would substantiate the check */
  evidence: string[];
  reference: string;
};

export type Alignment = 'not_eligible' | 'not_aligned' | 'incomplete' | 'potentially_aligned';
export const ALIGNMENT_LABELS: Record<Alignment, string> = {
  not_eligible: 'Not eligible',
  not_aligned: 'Not aligned',
  incomplete: 'Incomplete: data missing',
  potentially_aligned: 'Potentially aligned (preliminary)',
};

export type TaxonomyResult = { checks: TaxCheck[]; eligibility: CheckStatus; alignment: Alignment; summary: string; missing: TaxCheck[] };

const ref = (s: string) => `Delegated Regulation (EU) 2021/2139, Annex I, 7.1, ${s}`;
const yesNo = (v: boolean | null, okWhen = true): CheckStatus => (v === null ? 'missing' : v === okWhen ? 'passed' : 'failed');

export function assessTaxonomy(project: ProjectContext, s: Scenario): TaxonomyResult {
  const pv = project.inputs.values;
  const v = s.inputs.values;
  const gfa = project.gfaM2;
  const large = gfa === null ? null : gfa > LARGE_BUILDING_M2;
  const checks: TaxCheck[] = [];
  const add = (c: TaxCheck) => checks.push(c);

  // ---- Eligibility
  const newBuild = yes(pv, 'p.new_construction');
  add({
    id: 'eligibility',
    group: 'eligibility',
    title: 'Activity 7.1 Construction of new buildings',
    requirement: 'The project is the development of a new building (NACE F41.1, F41.2, including F43). Eligibility only means the activity is described in the Taxonomy; it says nothing about alignment.',
    status: newBuild === null ? 'missing' : newBuild ? 'passed' : 'not_applicable',
    detail: newBuild === null ? 'Not answered.' : newBuild ? 'New construction: eligible under 7.1.' : 'Not new construction: 7.1 does not apply (renovation is activity 7.2).',
    why: 'Alignment can only be assessed for an eligible activity.',
    evidence: ['Building permit or project description'],
    reference: 'Delegated Regulation (EU) 2021/2139, Annex I, 7.1, description of the activity',
  });

  // ---- Substantial contribution
  const ped = num(v, 'energy.primary');
  const nzeb = num(pv, 'p.nzeb');
  const pedLimit = nzeb === null ? null : nzeb * (1 - PED_MARGIN);
  add({
    id: 'sc1-ped',
    group: 'sc',
    title: 'Primary energy demand at least 10% below the NZEB threshold',
    requirement: 'The primary energy demand (PED) of the new building is at least 10% lower than the threshold set for nearly zero-energy buildings (NZEB) in national measures.',
    status: ped === null || nzeb === null ? 'missing' : ped <= pedLimit! ? 'passed' : 'failed',
    detail:
      ped === null || nzeb === null
        ? [ped === null ? 'PED of this scenario not entered.' : null, nzeb === null ? 'National NZEB threshold not entered (project settings).' : null].filter(Boolean).join(' ')
        : `PED ${ped.toFixed(1)} kWh/m²·yr vs limit ${pedLimit!.toFixed(1)} kWh/m²·yr (NZEB ${nzeb.toFixed(1)} − 10%)${ped <= pedLimit! ? '' : `: ${(ped - pedLimit!).toFixed(1)} kWh/m²·yr too high`}.${str(v, 'energy.tool') ? ` Calculated with ${str(v, 'energy.tool')}.` : ''}`,
    why: 'This is the core climate mitigation criterion; without PED and the national threshold the building cannot be assessed.',
    evidence: ['Energy performance calculation (national method)', 'National NZEB regulation with the threshold for this building type'],
    reference: ref('substantial contribution, criterion 1'),
  });
  const epc = yes(v, 'energy.as_built_epc');
  add({
    id: 'sc1-epc',
    group: 'sc',
    title: 'Energy performance certified with an as-built EPC',
    requirement: 'The energy performance is certified using an as-built Energy Performance Certificate.',
    status: epc === null ? 'missing' : epc ? 'passed' : 'missing',
    detail: epc ? 'As-built EPC issued.' : 'No as-built EPC yet. In the design phase this stays open until completion.',
    why: 'Design values must be confirmed by the as-built certificate.',
    evidence: ['As-built Energy Performance Certificate'],
    reference: ref('substantial contribution, criterion 1'),
  });
  const air = str(v, 'energy.airtightness');
  add({
    id: 'sc2-airtightness',
    group: 'sc',
    title: 'Airtightness and thermal integrity testing (buildings above 5000 m²)',
    requirement:
      'For buildings larger than 5000 m², upon completion the building is tested for airtightness and thermal integrity; robust and traceable quality control during construction is an acceptable alternative.',
    status: large === null ? 'missing' : !large ? 'not_applicable' : air === null ? 'missing' : air === 'no' ? 'failed' : 'passed',
    detail:
      large === null
        ? 'Floor area not set: cannot tell whether the 5000 m² threshold applies.'
        : !large
          ? `Floor area ${gfa!.toFixed(0)} m² ≤ ${LARGE_BUILDING_M2} m².`
          : air === null
            ? 'Not answered.'
            : air === 'tested'
              ? `Tested${num(v, 'energy.n50') !== null ? ` (n50 = ${num(v, 'energy.n50')} 1/h)` : ''}.`
              : air === 'qc'
                ? 'Quality control during construction instead of testing.'
                : 'Neither testing nor quality control planned.',
    why: 'Ensures the as-built envelope performs as designed.',
    evidence: ['Blower-door test report (EN ISO 9972)', 'Thermography report', 'or the construction quality control process'],
    reference: ref('substantial contribution, criterion 2'),
  });
  const lcaStages = [
    ['A1–A3', s.declared.product],
    ['A4–A5', s.declared.construction],
    ['B', s.declared.use],
    ['C', s.declared.eol],
  ] as const;
  const missingStages = lcaStages.filter(([, d]) => !d).map(([l]) => l);
  add({
    id: 'sc3-gwp-calc',
    group: 'sc',
    title: 'Life-cycle GWP calculated for each life-cycle stage (buildings above 5000 m²)',
    requirement: 'For buildings larger than 5000 m², the life-cycle Global Warming Potential of the building is calculated for each stage in the life cycle (Level(s) indicator 1.2 or EN 15978).',
    status: large === null ? 'missing' : !large ? 'not_applicable' : missingStages.length ? 'missing' : 'passed',
    detail:
      large === null
        ? 'Floor area not set.'
        : !large
          ? `Floor area ${gfa!.toFixed(0)} m² ≤ ${LARGE_BUILDING_M2} m².`
          : missingStages.length
            ? `The LCA in this app declares ${lcaStages.filter(([, d]) => d).map(([l]) => l).join(', ') || 'no stage'}; missing: ${missingStages.join(', ')}. Coverage of material lines: ${s.coveragePct.toFixed(0)}%.`
            : `All life-cycle stages declared (A–C total ${(s.totals.aToC / 1000).toFixed(1)} t CO₂e).`,
    why: 'The criterion asks for every life-cycle stage, not only A1–A3.',
    evidence: ['Whole-life carbon assessment per EN 15978 / Level(s) 1.2'],
    reference: ref('substantial contribution, criterion 3'),
  });
  const disclosed = yes(v, 'tax.gwp_disclosed');
  add({
    id: 'sc3-gwp-disclosure',
    group: 'sc',
    title: 'Life-cycle GWP disclosed to investors and clients on demand',
    requirement: 'The calculated life-cycle GWP is disclosed to investors and clients on demand.',
    status: large === null ? 'missing' : !large ? 'not_applicable' : yesNo(disclosed),
    detail: large === false ? 'Below 5000 m².' : disclosed === null ? 'Not answered.' : disclosed ? 'Disclosure available.' : 'Not disclosed.',
    why: 'Disclosure is part of the criterion, not only the calculation.',
    evidence: ['Carbon receipt or report from this app, or the whole-life carbon report'],
    reference: ref('substantial contribution, criterion 3'),
  });

  // ---- DNSH
  const riskDone = yes(pv, 'p.climate_risk_done');
  const adapted = yes(pv, 'p.adaptation_done');
  const material = Object.entries(project.inputs.hazards).filter(([, l]) => l === 'high' || l === 'medium').map(([k]) => k);
  add({
    id: 'dnsh-adaptation',
    group: 'dnsh',
    title: 'Climate change adaptation: physical climate risk assessment',
    requirement: 'A climate risk and vulnerability assessment identifies the physical climate risks material to the activity (Appendix A), and adaptation solutions reduce them.',
    status: riskDone === null ? 'missing' : !riskDone ? 'failed' : material.length && adapted === null ? 'missing' : material.length && !adapted ? 'failed' : 'passed',
    detail: riskDone === null ? 'Not answered.' : !riskDone ? 'No climate risk assessment.' : material.length ? `Material hazards: ${material.join(', ')}. Adaptation solutions ${adapted ? 'in the design' : adapted === false ? 'missing' : 'not answered'}.` : 'Assessment done; no hazard rated medium or high.',
    why: 'The building must not increase its own or others’ exposure to climate hazards.',
    evidence: ['Climate risk and vulnerability assessment (Appendix A)', 'Adaptation plan'],
    reference: ref('DNSH (2) climate change adaptation; Appendix A'),
  });
  const residential = yes(pv, 'p.residential');
  const water = WATER_LIMITS.map((w) => ({ ...w, value: num(v, w.key) }));
  const waterMissing = water.filter((w) => w.value === null);
  const waterOver = water.filter((w) => w.value !== null && w.value > w.limit);
  add({
    id: 'dnsh-water',
    group: 'dnsh',
    title: 'Water: flow rates of water appliances',
    requirement: 'Where installed (except in residential building units): taps ≤ 6 l/min, showers ≤ 8 l/min, WC full flush ≤ 6 l and average ≤ 3.5 l, urinals ≤ 1 l per flush, attested by product data sheets or labels.',
    status: residential ? 'not_applicable' : waterOver.length ? 'failed' : waterMissing.length ? 'missing' : 'passed',
    detail: residential
      ? 'Residential units only: not applicable.'
      : waterOver.length
        ? `Above the limit: ${waterOver.map((w) => `${w.label} ${w.value} ${w.unit} (max ${w.limit})`).join(', ')}.`
        : waterMissing.length
          ? `Not entered: ${waterMissing.map((w) => w.label).join(', ')}${residential === null ? '. Also answer whether the building has residential units only (project settings).' : '.'}`
          : 'All appliances within the limits.',
    why: 'Water efficiency of installed fittings must be attested.',
    evidence: ['Product data sheets or the EU water label of the specified fittings'],
    reference: ref('DNSH (3) sustainable use of water'),
  });
  const cdw = num(v, 'tax.cdw_recovery');
  const protocol = yes(v, 'tax.waste_protocol');
  const design = yes(v, 'tax.design_circularity');
  const ceStatuses: CheckStatus[] = [cdw === null ? 'missing' : cdw >= CDW_TARGET_PCT ? 'passed' : 'failed', yesNo(protocol), yesNo(design)];
  add({
    id: 'dnsh-circular',
    group: 'dnsh',
    title: 'Circular economy: construction waste and design for circularity',
    requirement: `At least ${CDW_TARGET_PCT}% (by weight) of non-hazardous construction and demolition waste is prepared for reuse, recycling or other material recovery; waste generation is limited (EU C&D Waste Protocol); designs support circularity (ISO 20887 or equivalent).`,
    status: worst(ceStatuses),
    detail: [
      cdw === null ? 'Waste recovery rate not entered.' : `Waste recovery ${cdw.toFixed(0)}% (target ≥ ${CDW_TARGET_PCT}%).`,
      protocol === null ? 'Waste protocol not answered.' : protocol ? 'Waste protocol followed.' : 'Waste protocol not followed.',
      design === null ? 'Design for circularity not answered (see the Circularity tab for disassembly data).' : design ? 'Design supports circularity.' : 'Design does not support circularity.',
    ].join(' '),
    why: 'Shows the building does not harm the transition to a circular economy.',
    evidence: ['Site waste management plan and waste records', 'Design for disassembly / adaptability statement (ISO 20887)'],
    reference: ref('DNSH (4) transition to a circular economy'),
  });
  const site = str(pv, 'p.site');
  const pollution: CheckStatus[] = [
    yesNo(yes(v, 'tax.no_asbestos_svhc')),
    yesNo(yes(v, 'tax.formaldehyde')),
    yesNo(yes(v, 'tax.voc')),
    site === null ? 'missing' : site === 'not_investigated' ? 'failed' : 'passed',
    yesNo(yes(v, 'tax.nuisance')),
  ];
  add({
    id: 'dnsh-pollution',
    group: 'dnsh',
    title: 'Pollution prevention: materials, emissions, site',
    requirement:
      'No asbestos or substances of very high concern above thresholds; interior materials meet formaldehyde (≤ 0.06 mg/m³) and carcinogenic VOC (≤ 0.001 mg/m³ after 28 days) emission limits; potentially contaminated sites are investigated; noise, dust and emissions during construction are reduced.',
    status: worst(pollution),
    detail: `${pollution.filter((x) => x === 'passed').length} of 5 sub-criteria confirmed${pollution.includes('failed') ? ', at least one not met' : ''}${pollution.includes('missing') ? ', some not answered' : ''}.`,
    why: 'Indoor air and site pollution criteria need product test reports and a site investigation.',
    evidence: ['Material declarations (REACH SVHC, asbestos-free)', 'Emission test reports (CEN/TS 16516, ISO 16000-3)', 'Site investigation (ISO 18400)'],
    reference: ref('DNSH (5) pollution prevention and control; Appendix C'),
  });
  const eia = yes(pv, 'p.eia_done');
  const land = yes(pv, 'p.protected_land');
  add({
    id: 'dnsh-biodiversity',
    group: 'dnsh',
    title: 'Biodiversity and ecosystems',
    requirement: 'EIA or screening completed where required (Appendix D); the building is not built on arable or crop land, greenfield land of recognised high biodiversity value, or forest land.',
    status: worst([yesNo(eia), yesNo(land, false)]),
    detail: [eia === null ? 'EIA not answered.' : eia ? 'EIA / screening done.' : 'EIA / screening not done.', land === null ? 'Land type not answered.' : land ? 'Built on protected land type.' : 'Not on protected land types.'].join(' '),
    why: 'The site must not damage valuable land or habitats.',
    evidence: ['EIA or screening decision', 'Land-use classification of the plot'],
    reference: ref('DNSH (6) biodiversity; Appendix D'),
  });

  // ---- Minimum safeguards
  add({
    id: 'ms',
    group: 'ms',
    title: 'Minimum safeguards (Article 18)',
    requirement: 'The undertaking follows the OECD Guidelines for Multinational Enterprises and the UN Guiding Principles on Business and Human Rights (human rights, bribery, taxation, fair competition).',
    status: 'not_assessed',
    detail: 'Assessed at company level, not per building; outside the scope of this tool.',
    why: 'Alignment also requires minimum safeguards of the reporting company.',
    evidence: ['Company due-diligence processes'],
    reference: 'Regulation (EU) 2020/852, Article 18',
  });

  const eligibility = checks[0].status;
  const core = checks.filter((c) => c.group === 'sc' || c.group === 'dnsh');
  const alignment: Alignment =
    eligibility === 'not_applicable'
      ? 'not_eligible'
      : core.some((c) => c.status === 'failed')
        ? 'not_aligned'
        : eligibility === 'missing' || core.some((c) => c.status === 'missing')
          ? 'incomplete'
          : 'potentially_aligned';
  const failed = core.filter((c) => c.status === 'failed').length;
  const missing = checks.filter((c) => c.status === 'missing');
  const summary =
    alignment === 'not_eligible'
      ? 'Activity 7.1 does not apply to this project.'
      : alignment === 'not_aligned'
        ? `${failed} criterion${failed === 1 ? '' : 's'} not met: the scenario would not be Taxonomy-aligned as designed.`
        : alignment === 'incomplete'
          ? `${missing.length} item${missing.length === 1 ? '' : 's'} need data or evidence before alignment can be judged.`
          : 'All assessed criteria pass. Minimum safeguards are assessed at company level.';
  return { checks, eligibility, alignment, summary, missing };
}

/** failed > missing > passed > not applicable (all N/A stays N/A). */
export function worst(statuses: CheckStatus[]): CheckStatus {
  if (statuses.includes('failed')) return 'failed';
  if (statuses.includes('missing')) return 'missing';
  if (statuses.includes('not_assessed')) return 'not_assessed';
  if (statuses.includes('passed')) return 'passed';
  return 'not_applicable';
}
