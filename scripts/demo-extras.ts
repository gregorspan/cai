/**
 * Demo data for the pages that start empty after an import: whole-life carbon (energy use),
 * certification readiness (LEED v5 + BREEAM) and sustainability beyond carbon.
 *
 * Every value here is illustrative demo data, labelled as such in its source field. Each part is
 * only written when it is still empty, so re-running the seed never overwrites what a user entered.
 * `pnpm seed:demo --reset-extras` deletes these demo inputs (and the project's certification
 * assessments) first and writes them fresh.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { assessmentEvidence, certificationAssessments, criterionAssessments, lineItems, projects, variantEnergy, variants, type Project } from '@/lib/db/schema';
import { getScheme } from '@/lib/certification/catalogs';
import { getEntitlements } from '@/lib/entitlements';
import { saveEnergy } from '@/lib/wholelife/store';
import { saveProjectInputs, saveVariantInputs } from '@/lib/sustainability/store';
import type { ProjectInputs, VariantInputs } from '@/lib/sustainability/inputs';
import { ensureAssessment, loadAssessment, recordEvaluation, updateCriterion, type CriterionPatch } from '@/lib/certification/service';
import { CONTEXT_CODE, ensureBreeam, loadBreeam, recordBreeamEvaluation, updateIssue } from '@/lib/certification/breeam/service';
import { todayIso } from '@/lib/epd/quality';

const SRC = 'Demo data (illustrative, not from a real calculation)';

type Key = 'A' | 'B' | 'C';

// ---------------------------------------------------------------------------
// Whole-life: delivered energy per year (kWh). A heat pump, B gas boiler, C biomass + electricity.
// ---------------------------------------------------------------------------

type EnergyRow = { end_use: 'heating' | 'hot_water' | 'cooling' | 'ventilation' | 'lighting' | 'other'; carrier: 'electricity' | 'natural_gas' | 'biomass'; kwh_per_year: number; factor_kg_per_kwh?: number | null };

const ENERGY: Record<Key, EnergyRow[]> = {
  A: [
    { end_use: 'heating', carrier: 'electricity', kwh_per_year: 3900 },
    { end_use: 'hot_water', carrier: 'electricity', kwh_per_year: 1600 },
    { end_use: 'ventilation', carrier: 'electricity', kwh_per_year: 450 },
    { end_use: 'lighting', carrier: 'electricity', kwh_per_year: 600 },
  ],
  B: [
    { end_use: 'heating', carrier: 'natural_gas', kwh_per_year: 9800 },
    { end_use: 'hot_water', carrier: 'natural_gas', kwh_per_year: 2700 },
    { end_use: 'ventilation', carrier: 'electricity', kwh_per_year: 300 },
    { end_use: 'lighting', carrier: 'electricity', kwh_per_year: 600 },
  ],
  C: [
    { end_use: 'heating', carrier: 'biomass', kwh_per_year: 7200, factor_kg_per_kwh: 0.03 },
    { end_use: 'hot_water', carrier: 'electricity', kwh_per_year: 1500 },
    { end_use: 'ventilation', carrier: 'electricity', kwh_per_year: 450 },
    { end_use: 'lighting', carrier: 'electricity', kwh_per_year: 600 },
  ],
};

// ---------------------------------------------------------------------------
// Sustainability inputs
// ---------------------------------------------------------------------------

const PROJECT_INPUTS: ProjectInputs = {
  values: {
    'p.country': 'Slovenia',
    'p.location': 'Ljubljana (continental climate)',
    'p.new_construction': true,
    'p.nzeb': 75,
    'p.residential': true,
    'p.levels_stage': '2',
    'p.study_period': 50,
    'p.climate_risk_done': true,
    'p.adaptation_done': true,
    'p.site': 'investigated',
    'p.eia_done': true,
    'p.protected_land': false,
    'p.grid_2050': 0.05,
  },
  sources: { 'p.nzeb': SRC, 'p.grid_2050': SRC },
  hazards: { heat: 'high', cold: 'low', wildfire: 'none', storm: 'medium', drought: 'low', precipitation: 'medium', flood: 'medium', landslide: 'low', subsidence: 'none' },
  pathway: {
    name: 'Demo decarbonisation pathway',
    source: SRC,
    points: [
      { year: 2025, value: 18 },
      { year: 2030, value: 13 },
      { year: 2040, value: 6 },
      { year: 2050, value: 1 },
    ],
  },
  focus: [],
};

/** λ (W/m·K) for the IFC build-up layers that have no ISO 10456 reference value, so U and ΣU·A can be calculated. */
const LAMBDA_SRC = `${SRC}; typical declared value`;
const LAMBDAS: VariantInputs['lambdas'] = Object.fromEntries(
  (
    [
      ['Apneno-cementni omet', 0.87],
      ['Silikatni zaključni omet', 0.7],
      ['Toplotna izolacija EPS', 0.035],
      ['Toplotna izolacija XPS', 0.034],
      ['Bitumenska hidroizolacija', 0.23],
      ['Cementni estrih', 1.4],
      ['Kamena volna', 0.036],
      ['Opečni modularni blok', 0.2],
      ['Lesena vlaknena izolacija', 0.04],
      ['Mavčno-vlaknena plošča', 0.32],
      ['Mavčno-kartonska plošča', 0.25],
    ] as const
  ).map(([m, lambda]) => [m, { lambda, source: LAMBDA_SRC }])
);

/** Assumed circularity data for materials without an explicit demo entry (Level(s) 2.4 needs every material). */
function defaultCirc(material: string): VariantInputs['materials'][string] {
  const m = material.toLowerCase();
  const base = { origin: 'assumption' as const, source: SRC };
  if (/beton|estrih/.test(m)) return { ...base, recycledPct: 5, reusable: false, recyclable: true, eol: 'recycling', connection: 'cast' };
  if (/omet|hidroizol|bitumen/.test(m)) return { ...base, recycledPct: 0, reusable: false, recyclable: false, eol: 'landfill', connection: 'chemical' };
  if (/jeklo|steel/.test(m)) return { ...base, recycledPct: 85, reusable: false, recyclable: true, eol: 'recycling', connection: 'cast' };
  if (/prodec|gravel/.test(m)) return { ...base, recycledPct: 0, reusable: true, recyclable: true, eol: 'reuse', connection: 'dry' };
  if (/les|wood|smreka|macesen/.test(m)) return { ...base, recycledPct: 0, reusable: true, recyclable: true, eol: 'reuse', connection: 'mechanical' };
  return { ...base, recycledPct: 10, reusable: false, recyclable: true, eol: 'recycling', connection: 'mechanical' };
}

const feedback = (thermal: number, air: number, light: number, acoustic: number, overall: number) => ({ respondents: 24, thermal, air, light, acoustic, overall, date: '2026-10-15' });

const wall = (layers: [string, number, number][]) => ({
  key: 'ext_wall',
  name: 'External wall',
  flow: 'horizontal' as const,
  replaces: null,
  layers: layers.map(([material, thicknessM, lambda]) => ({ material, thicknessM, lambda, source: SRC })),
});

/** Shared per-variant values; a few fields stay empty on purpose so the "missing" states show too. */
const common = {
  'energy.tool': 'KI Energija (demo)',
  'tax.gwp_disclosed': true,
  'tax.water_tap': 6,
  'tax.water_shower': 8,
  'tax.water_wc_full': 6,
  'tax.water_wc_avg': 3.5,
  'tax.waste_protocol': true,
  'tax.no_asbestos_svhc': true,
  'tax.nuisance': true,
  'levels.adaptability': true,
  'levels.value_risk': true,
  'energy.as_built_epc': false,
  'comfort.origin': 'simulation',
  'comfort.ventilation': 8,
  'comfort.daylight_target': 2,
  'comfort.airborne': 55,
  'comfort.impact': 50,
  'comfort.facade': 38,
  'neb.step_free': true,
  'neb.accessible_units': 20,
  'neb.sessions': 3,
  'neb.w_participatory': '2',
  'neb.w_multilevel': '1',
  'neb.w_transdisciplinary': '2',
  'road.renov_year': 2055,
} as const;

const VARIANT_INPUTS: Record<Key, Partial<VariantInputs>> = {
  A: {
    values: {
      ...common,
      'energy.primary': 68, 'energy.heating_need': 32, 'energy.cooling_need': 6, 'energy.delivered': 42, 'energy.epc_class': 'B1',
      'energy.airtightness': 'tested', 'energy.n50': 1.2,
      'tax.cdw_recovery': 78, 'tax.design_circularity': false, 'tax.formaldehyde': true, 'tax.voc': true,
      'levels.water': 38, 'levels.cdw': 95, 'levels.drainage': false,
      'cost.capex': 1850, 'cost.opex': 14,
      'comfort.overheat': 4.5, 'comfort.top_max': 28.5, 'comfort.co2': 750, 'comfort.daylight': 2.4,
      'road.overheat_2050': 11, 'road.renov_energy': 25, 'road.renov_embodied': 18,
      'neb.b_quality': '1', 'neb.b_sensory': '1', 'neb.b_public': '1', 'neb.t_inclusive': '1', 'neb.t_shared': '1',
    },
    lambdas: LAMBDAS,
    assemblies: [wall([['Apneno-cementni omet', 0.015, 0.87], ['Armirani beton C25/30', 0.2, 2.3], ['Toplotna izolacija EPS', 0.2, 0.035], ['Silikatni zaključni omet', 0.005, 0.7]])],
    materials: {
      'Armirani beton C25/30': { recycledPct: 5, reusable: false, recyclable: true, eol: 'recycling', connection: 'cast', origin: 'assumption', source: SRC },
      'Armaturno jeklo B500B': { recycledPct: 85, reusable: false, recyclable: true, eol: 'recycling', connection: 'cast', origin: 'assumption', source: SRC },
      'Toplotna izolacija EPS': { recycledPct: 0, reusable: false, recyclable: false, eol: 'recovery', connection: 'chemical', origin: 'assumption', source: SRC },
      'PVC okenski okvir': { recycledPct: 10, reusable: false, recyclable: true, eol: 'recycling', connection: 'mechanical', origin: 'assumption', source: SRC },
    },
    feedback: feedback(3.6, 3.9, 3.7, 4.1, 3.8),
    decisions: [{ id: 'a1', value: 'sustainable', text: 'Heat pump with PV-ready roof instead of a gas boiler.', date: '2026-09-12' }],
  },
  B: {
    values: {
      ...common,
      'energy.primary': 92, 'energy.heating_need': 38, 'energy.cooling_need': 4, 'energy.delivered': 118, 'energy.epc_class': 'C',
      'energy.airtightness': 'qc',
      'tax.cdw_recovery': 72, 'tax.design_circularity': false, 'tax.formaldehyde': true, 'tax.voc': true,
      'levels.water': 40, 'levels.cdw': 110, 'levels.drainage': false,
      'cost.capex': 1720, 'cost.opex': 19,
      'comfort.overheat': 2.8, 'comfort.top_max': 27.4, 'comfort.co2': 800, 'comfort.daylight': 2.1,
      'road.overheat_2050': 8, 'road.renov_energy': 40, 'road.renov_embodied': 22,
      'neb.b_quality': '2', 'neb.b_sensory': '2', 'neb.b_public': '1', 'neb.t_inclusive': '1', 'neb.t_shared': '2',
    },
    lambdas: LAMBDAS,
    assemblies: [wall([['Apneno-cementni omet', 0.015, 0.87], ['Opečni modularni blok', 0.29, 0.21], ['Kamena volna', 0.16, 0.036], ['Silikatni zaključni omet', 0.005, 0.7]])],
    materials: {
      'Opečni modularni blok': { recycledPct: 0, reusable: true, recyclable: true, eol: 'recycling', connection: 'chemical', origin: 'assumption', source: SRC },
      'Kamena volna': { recycledPct: 25, reusable: false, recyclable: true, eol: 'recycling', connection: 'mechanical', emissionLabel: 'EUCEB', origin: 'assumption', source: SRC },
      'Armirani beton C25/30': { recycledPct: 5, reusable: false, recyclable: true, eol: 'recycling', connection: 'cast', origin: 'assumption', source: SRC },
    },
    feedback: feedback(4.0, 3.7, 3.5, 4.2, 3.9),
    decisions: [{ id: 'b1', value: 'beautiful', text: 'Exposed brick in the stairwell to give the entrance a local character.', date: '2026-09-20' }],
  },
  C: {
    values: {
      ...common,
      'energy.primary': 55, 'energy.heating_need': 28, 'energy.cooling_need': 7, 'energy.delivered': 98, 'energy.epc_class': 'A2',
      'energy.airtightness': 'tested', 'energy.n50': 0.6,
      'tax.cdw_recovery': 85, 'tax.design_circularity': true, 'tax.formaldehyde': true, 'tax.voc': true,
      'levels.water': 36, 'levels.cdw': 45, 'levels.drainage': true,
      'cost.capex': 2050, 'cost.opex': 12,
      'comfort.overheat': 6.2, 'comfort.top_max': 29.1, 'comfort.co2': 700, 'comfort.daylight': 2.6,
      'road.overheat_2050': 15, 'road.renov_energy': 15, 'road.renov_embodied': 9,
      'neb.b_quality': '3', 'neb.b_sensory': '3', 'neb.b_public': '2', 'neb.t_inclusive': '2', 'neb.t_shared': '2',
    },
    lambdas: LAMBDAS,
    assemblies: [
      wall([['Mavčno-vlaknena plošča', 0.0125, 0.32], ['Križno lepljen les (CLT)', 0.1, 0.13], ['Lesena vlaknena izolacija', 0.24, 0.042], ['Lesena fasadna obloga (macesen)', 0.022, 0.13]]),
    ],
    materials: {
      'Križno lepljen les (CLT)': { recycledPct: 0, reusable: true, recyclable: true, eol: 'reuse', connection: 'mechanical', origin: 'assumption', source: SRC },
      'Lesena vlaknena izolacija': { recycledPct: 30, reusable: false, recyclable: true, eol: 'recovery', connection: 'dry', emissionLabel: 'Blue Angel', origin: 'assumption', source: SRC },
      'Lesena fasadna obloga (macesen)': { recycledPct: 0, reusable: true, recyclable: true, eol: 'reuse', connection: 'mechanical', origin: 'assumption', source: SRC },
      'Mavčno-vlaknena plošča': { recycledPct: 20, reusable: false, recyclable: true, eol: 'recycling', connection: 'mechanical', emissionLabel: 'EMICODE EC1', origin: 'assumption', source: SRC },
    },
    feedback: feedback(3.8, 4.3, 4.1, 3.6, 4.2),
    decisions: [
      { id: 'c1', value: 'sustainable', text: 'CLT structure with dry, screwed connections so panels can be taken apart and reused.', date: '2026-09-05' },
      { id: 'c2', value: 'together', text: 'Two neighbour workshops on the shared courtyard and bicycle storage.', date: '2026-10-02' },
    ],
  },
};

// ---------------------------------------------------------------------------
// LEED v5 demo: what the team declared and which (demo) evidence exists.
// evidence: 'accepted' = all documents accepted internally, 'partly' = first accepted, rest submitted,
// 'submitted' = waiting for review. A declaration without evidence would show as "missing data".
// ---------------------------------------------------------------------------

type LeedDemo = { code: string; pathway?: boolean; patch?: CriterionPatch; evidence?: 'accepted' | 'partly' | 'submitted' };
const LEED_DEMO: LeedDemo[] = [
  { code: 'IPp1', evidence: 'accepted' },
  { code: 'IPp2', evidence: 'submitted' },
  { code: 'IPp3', patch: { declaredNote: 'Demo: carbon assessment from this app (embodied + operational).' }, evidence: 'partly' },
  { code: 'IPc1', pathway: true, patch: { declaredPoints: 1 }, evidence: 'accepted' },
  { code: 'LTc1', patch: { notApplicable: true, notApplicableReason: 'Demo: previously developed urban plot.' } },
  { code: 'LTc3', pathway: true, patch: { declaredPoints: 3, declaredNote: 'Demo: walkable neighbourhood, tram within 400 m.' }, evidence: 'submitted' },
  { code: 'LTc5', pathway: true, patch: { declaredPoints: 1 }, evidence: 'partly' },
  { code: 'SSp1', evidence: 'accepted' },
  { code: 'SSc3', pathway: true, patch: { declaredPoints: 2, declaredNote: 'Demo: green roof and retention tank.' }, evidence: 'submitted' },
  { code: 'WEp1', evidence: 'accepted' },
  { code: 'WEp2', evidence: 'accepted' },
  { code: 'WEc2', pathway: true, patch: { declaredPoints: 3 }, evidence: 'partly' },
  { code: 'EAp1', evidence: 'partly' },
  { code: 'EAp2', evidence: 'submitted' },
  { code: 'EAp3', evidence: 'submitted' },
  { code: 'EAp4', evidence: 'accepted' },
  { code: 'EAp5', evidence: 'accepted' },
  { code: 'EAc1', pathway: true, patch: { declaredPoints: 5, declaredNote: 'Demo: air-to-water heat pump, no gas connection.' }, evidence: 'accepted' },
  { code: 'EAc3', pathway: true, patch: { declaredPoints: 6 }, evidence: 'submitted' },
  { code: 'EAc4', pathway: true, patch: { declaredPoints: 2, declaredNote: 'Demo: 8 kWp rooftop PV.' }, evidence: 'partly' },
  { code: 'MRp1', evidence: 'accepted' },
  { code: 'MRp2' },
  { code: 'MRc2', pathway: true, evidence: 'submitted' },
  { code: 'MRc3', pathway: true, patch: { declaredPoints: 1 }, evidence: 'submitted' },
  { code: 'MRc5', pathway: true, patch: { declaredPoints: 1 }, evidence: 'partly' },
  { code: 'EQp1', evidence: 'accepted' },
  { code: 'EQp2', evidence: 'partly' },
  { code: 'EQp3', evidence: 'accepted' },
  { code: 'EQc2', pathway: true, patch: { declaredPoints: 3, declaredNote: 'Demo: daylight, views and acoustic quality.' }, evidence: 'submitted' },
  { code: 'EQc3', pathway: true, patch: { declaredPoints: 1 }, evidence: 'accepted' },
  { code: 'PRc2', pathway: true, patch: { declaredPoints: 1 }, evidence: 'accepted' },
];

/** Removes the demo inputs of these variants and the project's certification assessments, so the seed can write them fresh. */
async function resetExtras(projectId: number, variantIds: number[]) {
  if (variantIds.length) {
    await db.delete(variantEnergy).where(inArray(variantEnergy.variantId, variantIds));
    await db.update(variants).set({ sustainability: null }).where(inArray(variants.id, variantIds));
  }
  await db.update(projects).set({ sustainability: null }).where(eq(projects.id, projectId));
  await db.delete(certificationAssessments).where(eq(certificationAssessments.projectId, projectId));
  console.log('demo extras reset (energy, sustainability inputs, certification assessments)');
}

export async function seedDemoExtras(project: Project, userId: number, demoVariants: { id: number; name: string; key: string }[], opts: { reset?: boolean } = {}) {
  const byKey = new Map<Key, number>();
  for (const v of demoVariants) byKey.set(v.key.charAt(0) as Key, v.id);
  const ids = [...byKey.values()];
  if (opts.reset) await resetExtras(project.id, ids);
  const rows = ids.length ? await db.select().from(variants).where(inArray(variants.id, ids)) : [];
  const vrow = new Map(rows.map((r) => [r.id, r]));

  // Whole-life: energy rows
  const withEnergy = new Set((ids.length ? await db.select({ id: variantEnergy.variantId }).from(variantEnergy).where(inArray(variantEnergy.variantId, ids)) : []).map((r) => r.id));
  for (const [k, id] of byKey) {
    if (withEnergy.has(id)) continue;
    await saveEnergy(id, ENERGY[k]);
    console.log(`${vrow.get(id)?.name}: energy use added (whole-life)`);
  }

  // Sustainability: project and per-variant inputs
  const [p] = await db.select().from(projects).where(eq(projects.id, project.id));
  if (!p.sustainability) {
    await saveProjectInputs(project.id, PROJECT_INPUTS);
    console.log('project sustainability inputs added');
  }
  for (const [k, id] of byKey) {
    if (vrow.get(id)?.sustainability) continue;
    const texts = await db.selectDistinct({ t: lineItems.materialText }).from(lineItems).where(eq(lineItems.variantId, id));
    const materials = { ...Object.fromEntries(texts.filter((x) => x.t).map((x) => [x.t, defaultCirc(x.t!)])), ...VARIANT_INPUTS[k].materials };
    await saveVariantInputs(id, { sources: {}, feedback: null, ...VARIANT_INPUTS[k], materials });
    console.log(`${vrow.get(id)?.name}: sustainability inputs added`);
  }

  // Certification needs ready variants (the assessments compare design vs baseline).
  const design = byKey.get('C');
  const baseline = byKey.get('A');
  if (!design || !baseline || vrow.get(design)?.status !== 'ready' || vrow.get(baseline)?.status !== 'ready') {
    console.log('certification demo skipped: variants are not matched yet');
    return;
  }
  const { allStages } = await getEntitlements(project.teamId);

  // LEED v5: settings once, then each demo criterion only while it has no state yet
  const leed = await ensureAssessment(project, userId);
  const scheme = getScheme(leed.schemeId)!;
  const existing = new Set((await db.select({ code: criterionAssessments.criterionCode }).from(criterionAssessments).where(eq(criterionAssessments.assessmentId, leed.id))).map((r) => r.code));
  const withEvidence = new Set((await db.select({ code: assessmentEvidence.criterionCode }).from(assessmentEvidence).where(eq(assessmentEvidence.assessmentId, leed.id))).map((r) => r.code));
  if (!existing.size) {
    await db
      .update(certificationAssessments)
      .set({ isDemo: true, targetLevel: 'gold', designVariantId: design, baselineVariantId: baseline, updatedAt: new Date() })
      .where(eq(certificationAssessments.id, leed.id));
  }
  // MRp2 asks for a strategy per top embodied-carbon source; name them for every material of the design.
  const designMaterials = await db.selectDistinct({ t: lineItems.materialText }).from(lineItems).where(eq(lineItems.variantId, design));
  const strategy = 'Demo: compared lower-carbon products and suppliers, and reduced quantities with a lighter structure.';
  const strategies = Object.fromEntries([...['concrete', 'masonry', 'structural_steel', 'insulation', 'aluminium', 'wood', 'cladding', 'glass'], ...designMaterials.map((m) => `material:${m.t}`)].map((k) => [k, strategy]));
  let changed = 0;
  for (const d of LEED_DEMO) {
    const c = scheme.criteria.find((x) => x.code === d.code);
    if (!c) continue;
    if (!existing.has(d.code)) {
      const patch: CriterionPatch = { ...d.patch };
      if (d.pathway && c.pathways.length) patch.selectedPathways = [c.pathways[0].id];
      if (d.code === 'MRp2') patch.data = { scopeConfirmed: true, hardscape: 'none_in_project', strategies };
      await updateCriterion(leed.id, d.code, patch, userId);
      changed++;
    }
    if (d.evidence && !withEvidence.has(d.code)) {
      const reqs = c.requirements.filter((r) => r.mode !== 'automated' && !r.id.endsWith('-pathway'));
      for (const [i, r] of reqs.entries()) {
        const accepted = d.evidence === 'accepted' || (d.evidence === 'partly' && i === 0);
        await db.insert(assessmentEvidence).values({
          assessmentId: leed.id,
          criterionCode: c.code,
          requirementId: r.id,
          evidenceType: 'declaration',
          declaration: `Demo declaration for ${c.code} ${c.name} (${r.label}). Illustrative only, no real document.`,
          verification: accepted ? 'accepted' : 'submitted',
          reviewerId: accepted ? userId : null,
          reviewedAt: accepted ? new Date() : null,
          reviewNote: accepted ? 'Demo: accepted internally.' : null,
          uploadedBy: userId,
        });
      }
      changed++;
    }
  }
  if (changed) {
    const [row] = await db.select().from(certificationAssessments).where(eq(certificationAssessments.id, leed.id));
    await recordEvaluation(await loadAssessment(project, row, allStages), userId);
    console.log(`LEED v5 demo data added (${changed} criteria/evidence sets)`);
  }

  // BREEAM: assessment context, if not entered yet
  const breeam = await ensureBreeam(project, userId);
  const [ctx] = await db
    .select({ id: criterionAssessments.id })
    .from(criterionAssessments)
    .where(and(eq(criterionAssessments.assessmentId, breeam.id), eq(criterionAssessments.criterionCode, CONTEXT_CODE)));
  if (!ctx) {
    await db
      .update(certificationAssessments)
      .set({ isDemo: true, designVariantId: design, baselineVariantId: baseline, updatedAt: new Date() })
      .where(eq(certificationAssessments.id, breeam.id));
    await updateIssue(
      breeam.id,
      CONTEXT_CODE,
      {
        data: {
          country: 'Slovenia',
          buildingType: 'Residential',
          fitOut: 'FULLY_FITTED',
          assessmentType: 'New Construction',
          stage: 'TECHNICAL_DESIGN',
          giaM2: project.gfaM2 ? Math.round(Number(project.gfaM2) * 0.9) : null,
          giaSource: SRC,
          specificationDate: todayIso(),
        },
      },
      userId
    );
    const [row] = await db.select().from(certificationAssessments).where(eq(certificationAssessments.id, breeam.id));
    await recordBreeamEvaluation(await loadBreeam(project, row, allStages), userId);
    console.log('BREEAM demo assessment added');
  }
}
