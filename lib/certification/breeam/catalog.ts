/**
 * BREEAM International New Construction v7.1 — Materials category: research-supported catalog.
 *
 * Only the existence and names of the five issues, their aims (our own words), the evidence a
 * team would typically collect, and historical reference values are recorded here. Every entry
 * carries provenance. Nothing is VERIFIED_FOR_V7_1: the v7.1 technical manual has not been
 * reviewed. See docs/certification/breeam/BREEAM_SOURCE_RECONCILIATION.md.
 *
 * Upgrading a rule to VERIFIED_FOR_V7_1: bump BREEAM_CATALOG_VERSION, change the provenance of
 * that rule only, and record the comparison in the reconciliation doc. Stored history keeps the
 * catalog version it was evaluated with, so earlier reports are not rewritten.
 */
import type { DesignStage, IssueDef, RuleProvenance, SourceDef, SourceId } from './types';

export const BREEAM_SCHEME_ID = 'breeam-int-nc-v7.1-mat';
export const BREEAM_CATALOG_VERSION = 'breeam-int-nc-7.1-materials/research-2026-11-14';
export const BREEAM_SCHEME_NAME = 'BREEAM International New Construction v7.1 — Materials';

export const BREEAM_DISCLAIMER =
  'Research-supported readiness preview. Not an official BREEAM assessment or verified v7.1 credit award. The full v7.1 technical manual has not been reviewed; reference values come from v7.0 documents and are shown for orientation only.';

export const SOURCES: Record<SourceId, SourceDef> = {
  S1: {
    id: 'S1',
    title: 'BREEAM New Construction V7.1 resources, downloads and FAQs',
    publisher: 'BRE',
    version: '7.1',
    date: 'checked 2026-11-14',
    url: 'https://breeam.com/breeam-newconstructionv7/downloads',
    status: 'CURRENT_OFFICIAL_GUIDANCE',
    use: 'Establishes that v7.1 exists and is a targeted update to v7 (FAQ lists Man 01, Man 04, energy and qualification changes; Materials not mentioned). Not a source of Materials scoring rules.',
    reviewed: 'partial',
  },
  S2: {
    id: 'S2',
    title: 'BREEAM Knowledge Base: GN51 v1.1 and Mat 01 / Mat 03 knowledge-base entries',
    publisher: 'BRE',
    version: 'GN51 v1.1 (28 Oct 2026)',
    date: '2026-10-28',
    url: 'https://kb.breeam.com/knowledgebase/gn51/',
    status: 'CURRENT_OFFICIAL_GUIDANCE',
    use: 'Mat 01 LCA scope, methodology and submission (KBCN1916: upload LCA results from approved software; GWP-total A1–A5, B1–B5, C1–C4 and module D reported). Supporting guidance, not the technical manual.',
    reviewed: 'partial',
  },
  S3: {
    id: 'S3',
    title: 'BREEAM International New Construction Version 7.0.0 — pre-release for feedback',
    publisher: 'BRE Global',
    version: '7.0.0 PRE-RELEASE',
    date: '2024-07-31',
    url: 'https://files.bregroup.com/breeam/technicalmanuals/sd/international-new-construction-version-7/pre-release/content/resources/downloads/pdf/INT-NC-V7--PRE-RELEASE.pdf',
    status: 'OFFICIAL_PRE_RELEASE_REFERENCE',
    use: 'Catalog shape, issue names, conceptual workflows and preliminary credit maxima (pp. 252–277). Draft: cannot confer a v7.1 credit.',
    reviewed: 'not_reviewed',
  },
  S4: {
    id: 'S4',
    title: 'SD6073 BREEAM International New Construction Version 7 technical manual (third-party hosted)',
    publisher: 'Third-party host (Scribd); authenticity not established',
    version: '7.0.0',
    date: '2025-07-16',
    url: 'https://www.scribd.com/document/903798805/SD6073-BREEAM-International-New-Construction-Version-7-Technical-Manual',
    status: 'THIRD_PARTY_UNVERIFIED',
    use: 'Cross-check of the pre-release; Mat 02 calculator parameters (pp. 286–288). Never labelled verified.',
    reviewed: 'not_reviewed',
  },
  S5: {
    id: 'S5',
    title: 'Official v7.1 manual, addendum or assessor-approved rule sheet',
    publisher: 'BRE / licensed assessor',
    version: '7.1',
    date: 'not available',
    url: null,
    status: 'VERIFIED_FOR_V7_1',
    use: 'Not available to the team. When supplied, rules are migrated to VERIFIED_FOR_V7_1 after a documented comparison.',
    reviewed: 'not_reviewed',
  },
};

export function prov(issueCode: string, sourceId: SourceId, printPages: string | null = null, lastVerifiedAt: string | null = null): RuleProvenance {
  const s = SOURCES[sourceId];
  return {
    scheme: 'BREEAM_INTERNATIONAL_NC',
    targetVersion: '7.1',
    issueCode,
    sourceId,
    sourceVersion: s.version,
    sourceStatus: s.status,
    sourceUrl: s.url,
    printPages,
    lastVerifiedAt,
    applicabilityReview: 'REQUIRED',
    productionScoringEnabled: false,
  };
}

const ALL: DesignStage[] = ['EARLY_DESIGN', 'TECHNICAL_DESIGN', 'POST_CONSTRUCTION'];
const POST: DesignStage[] = ['POST_CONSTRUCTION'];
const DESIGN: DesignStage[] = ['EARLY_DESIGN', 'TECHNICAL_DESIGN'];

export const ISSUES: IssueDef[] = [
  {
    code: 'Mat 01',
    key: 'mat01',
    name: 'Building life cycle assessment',
    priority: 'P0',
    aim: 'Measure and report the whole-building life-cycle impact (not only A1–A3 product emissions) at several design stages, and use it to compare options and lower embodied carbon.',
    appSupport: 'Quantities, EPD links and GWP per life-cycle module come from the existing calculation engine; the app shows which modules and building parts are covered, normalises by a confirmed GIA, and lists hotspots.',
    automation: 'Existing LCA/GWP/EPD data plus coverage and stage-aware readiness checks',
    evidence: [
      { id: 'lca-results', label: 'LCA results export from the LCA software used (e.g. Excel output)', stages: ALL, provenance: prov('Mat 01', 'S2') },
      { id: 'gia-measurement', label: 'GIA measurement (drawing schedule or area report)', stages: ALL, provenance: prov('Mat 01', 'S3', '252–258') },
      { id: 'assumptions', label: 'Scenario assumptions: transport (A4), construction (A5), service lives and replacements (B4), end of life (C1–C4)', stages: ALL, provenance: prov('Mat 01', 'S2') },
      { id: 'option-appraisal', label: 'Documented option appraisal (design alternatives compared)', stages: DESIGN, provenance: prov('Mat 01', 'S3', '252–258') },
      { id: 'as-built-lca', label: 'Post-construction LCA based on as-built quantities and installed products', stages: POST, provenance: prov('Mat 01', 'S3', '252–258') },
    ],
    reference: [
      { key: 'max', label: 'Ordinary credits (fully fitted, historical v7)', value: 7, provenance: prov('Mat 01', 'S3', '252–258') },
      { key: 'max-s4', label: 'Ordinary credits (fully fitted, historical v7, 2025 text)', value: 7, provenance: prov('Mat 01', 'S4', '278–285') },
      { key: 'exemplary', label: 'Exemplary credits', value: 'possible; conditions not reviewed', provenance: prov('Mat 01', 'S3', '252–258') },
      { key: 'groups', label: 'Achievement groups', value: 'early design LCA, technical design LCA, post-construction LCA, embodied-carbon benchmark comparison', provenance: prov('Mat 01', 'S4', '278–285') },
    ],
    provenance: [prov('Mat 01', 'S2'), prov('Mat 01', 'S3', '252–258'), prov('Mat 01', 'S4', '278–285')],
    guardrails: [
      'A1–A3 alone is not a whole-building LCA.',
      'Missing module values are unknown, not zero. Module D is reported separately and never subtracted.',
      'kg CO₂e/m² GIA is shown only with a confirmed GIA; the project GFA is a different measure.',
      'No national or BREEAM benchmark is invented; a project baseline variant is not a BREEAM benchmark.',
      'GWP is one indicator. Other core LCA indicators are not calculated by this app.',
    ],
  },
  {
    code: 'Mat 02',
    key: 'mat02',
    name: 'Environmental product declarations',
    priority: 'P0/P1',
    aim: 'Encourage specifying construction products that have valid, verified environmental product declarations, preferably product-specific ones, across several material categories.',
    appSupport: 'Every specified product is joined to its EPD (manufacturer, EPD number, programme operator, standard, validity). The team classifies the EPD kind and material category; the app flags duplicates, expired-at-specification and unverifiable declarations.',
    automation: 'EPD inventory, eligibility, classification and duplicates; research calculator only when explicitly enabled',
    evidence: [
      { id: 'spec-schedule', label: 'Specification schedule listing the products', stages: ALL, provenance: prov('Mat 02', 'S3', '259–261') },
      { id: 'epd-documents', label: 'EPD documents of the specified products', stages: ALL, provenance: prov('Mat 02', 'S3', '259–261') },
      { id: 'installation-proof', label: 'Purchase, delivery or installation confirmation of the products', stages: POST, provenance: prov('Mat 02', 'S4', '286–288') },
    ],
    reference: [
      { key: 'max', label: 'Ordinary credits (historical v7)', value: 1, provenance: prov('Mat 02', 'S3', '259–261') },
      { key: 'threshold', label: 'EPD reference-point threshold (historical v7, 2025 text)', value: 20, provenance: prov('Mat 02', 'S4', '286–288') },
      { key: 'cap', label: 'Maximum contribution per material category (historical v7, 2025 text)', value: 4, provenance: prov('Mat 02', 'S4', '286–288') },
      { key: 'weights', label: 'EPD-type weights (historical v7, 2025 text)', value: '0.5 / 0.75 / 1.5', provenance: prov('Mat 02', 'S4', '286–288') },
    ],
    provenance: [prov('Mat 02', 'S3', '259–261'), prov('Mat 02', 'S4', '286–288')],
    guardrails: [
      'A low GWP factor does not make a product count for Mat 02; the declaration itself and its eligibility matter.',
      'Validity is checked at the specification date, not only today.',
      'One EPD used by several products, or one product on several lines, is not counted twice.',
      'The research calculator is off by default and never feeds a credit, a total or a rating.',
    ],
  },
  {
    code: 'Mat 03',
    key: 'mat03',
    name: 'Responsible sourcing of construction products',
    priority: 'P1',
    aim: 'Show that timber is legally harvested and traded, that a sustainable procurement plan guides product selection, and that key products come from responsibly managed supply chains.',
    appSupport: 'The app identifies timber products in the bill of quantities, keeps the procurement plan and sourcing-certificate inventory, and separates declared from verified certificates.',
    automation: 'Evidence inventory and expert-reviewed readiness',
    evidence: [
      { id: 'timber-legality', label: 'Legally harvested and traded timber: supplier declarations and chain-of-custody documents', stages: ALL, provenance: prov('Mat 03', 'S3', '262–270') },
      { id: 'procurement-plan', label: 'Sustainable procurement plan', stages: ALL, provenance: prov('Mat 03', 'S3', '262–270') },
      { id: 'sourcing-certificates', label: 'Responsible sourcing / EMS certificates of products', stages: ALL, provenance: prov('Mat 03', 'S2') },
      { id: 'purchase-records', label: 'Post-construction purchasing and delivery records', stages: POST, provenance: prov('Mat 03', 'S2') },
    ],
    reference: [
      { key: 'max', label: 'Ordinary credits (historical v7)', value: 4, provenance: prov('Mat 03', 'S3', '262–270') },
      { key: 'exemplary', label: 'Exemplary credit', value: 'possible; conditions not reviewed', provenance: prov('Mat 03', 'S3', '262–270') },
      { key: 'prerequisite', label: 'Legally harvested and traded timber', value: 'prerequisite in v7 references', provenance: prov('Mat 03', 'S3', '262–270') },
      { key: 'routes', label: 'Route 1 / Route 2', value: 'historical v7 concepts; not modelled', provenance: prov('Mat 03', 'S4', '289–297') },
    ],
    provenance: [prov('Mat 03', 'S2'), prov('Mat 03', 'S3', '262–270'), prov('Mat 03', 'S4', '289–297')],
    guardrails: [
      'No timber in the bill of quantities does not prove there is no timber: the scope has to be confirmed.',
      'An EPD is not a responsible-sourcing certificate.',
      'A claimed certification scheme without a certificate is a declaration only.',
      'Recognition of sourcing schemes needs the current GN18 and an assessor.',
    ],
  },
  {
    code: 'Mat 04',
    key: 'mat04',
    name: 'Durability and resilience',
    priority: 'P2',
    aim: 'Protect exposed parts of the building fabric and landscape from damage (traffic, vehicles, trolleys, deliveries, misuse, weather) through robust design, so materials need replacing less often.',
    appSupport: 'An evidence-driven checklist of vulnerable zones and protective measures with drawings, photos and a reviewer decision.',
    automation: 'Contextual checklist; reviewer decision required',
    evidence: [
      { id: 'vulnerable-zones', label: 'Plan or schedule identifying vulnerable zones', stages: ALL, provenance: prov('Mat 04', 'S3', '271–274') },
      { id: 'protection-details', label: 'Drawings, details or specifications of protective measures', stages: ALL, provenance: prov('Mat 04', 'S3', '271–274') },
      { id: 'as-built-photos', label: 'Photographs of installed protection', stages: POST, provenance: prov('Mat 04', 'S4', '298–301') },
    ],
    reference: [{ key: 'max', label: 'Ordinary credits (historical v7)', value: 1, provenance: prov('Mat 04', 'S3', '271–274') }],
    provenance: [prov('Mat 04', 'S3', '271–274'), prov('Mat 04', 'S4', '298–301')],
    guardrails: ['Physical robustness cannot be inferred from an EPD.', 'A completed checklist is not a credit.'],
  },
  {
    code: 'Mat 05',
    key: 'mat05',
    name: 'Material efficiency',
    priority: 'P1',
    aim: 'Use materials efficiently through design and construction, documented at each project phase, without compromising durability, service life or structural performance.',
    appSupport: 'A phase-by-phase record of objectives, options, decisions and results, linked to quantity and GWP comparisons between design variants.',
    automation: 'Phase evidence plus variant comparisons',
    evidence: [
      { id: 'milestone-records', label: 'Meeting notes or decision records per phase', stages: ALL, provenance: prov('Mat 05', 'S3', '275–277') },
      { id: 'efficiency-options', label: 'Options investigated with quantities (take-offs, comparisons)', stages: ALL, provenance: prov('Mat 05', 'S3', '275–277') },
      { id: 'implementation-results', label: 'Implemented measures and actual results', stages: POST, provenance: prov('Mat 05', 'S4', '302–304') },
    ],
    reference: [{ key: 'max', label: 'Ordinary credits (historical v7)', value: 1, provenance: prov('Mat 05', 'S3', '275–277') }],
    provenance: [prov('Mat 05', 'S3', '275–277'), prov('Mat 05', 'S4', '302–304')],
    guardrails: [
      'Lower mass or GWP does not prove Mat 05 compliance; the references describe documented actions across several stages.',
      'Reducing structural material needs a qualified engineer’s approval.',
    ],
  },
];

export const issueByCode = (code: string) => ISSUES.find((i) => i.code === code || i.key === code) ?? null;

/** Spec §3.3: a rule whose sources disagree is UNVERIFIED_OR_CONFLICTING. */
export function reconcileReference(values: { key: string; value: number | string; sourceId: SourceId }[]) {
  const byKey = new Map<string, { value: number | string; sourceId: SourceId }[]>();
  for (const v of values) byKey.set(v.key, [...(byKey.get(v.key) ?? []), v]);
  return [...byKey.entries()].map(([key, vs]) => {
    const distinct = new Set(vs.map((v) => String(v.value)));
    const conflicting = distinct.size > 1;
    const best = vs.map((v) => SOURCES[v.sourceId].status).includes('VERIFIED_FOR_V7_1') && !conflicting;
    return {
      key,
      values: vs,
      status: conflicting ? ('UNVERIFIED_OR_CONFLICTING' as const) : best ? ('VERIFIED_FOR_V7_1' as const) : SOURCES[vs[0].sourceId].status,
      scoringEnabled: false as const,
    };
  });
}
