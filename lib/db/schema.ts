import {
  pgTable,
  serial,
  varchar,
  text,
  timestamp,
  integer,
  numeric,
  jsonb,
  boolean,
  real,
  uniqueIndex,
  index,
  customType,
} from 'drizzle-orm/pg-core';
import { relations, sql } from 'drizzle-orm';
import { QUANTITY_SOURCES, type QuantitySource } from '../import/quantity-source';

export { QUANTITY_SOURCES, type QuantitySource };

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 100 }),
  email: varchar('email', { length: 255 }).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: varchar('role', { length: 20 }).notNull().default('member'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  deletedAt: timestamp('deleted_at'),
});

export const teams = pgTable('teams', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 100 }).notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  stripeCustomerId: text('stripe_customer_id').unique(),
  stripeSubscriptionId: text('stripe_subscription_id').unique(),
  stripeProductId: text('stripe_product_id'),
  planName: varchar('plan_name', { length: 50 }),
  subscriptionStatus: varchar('subscription_status', { length: 20 }),
});

export const teamMembers = pgTable('team_members', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id),
  teamId: integer('team_id')
    .notNull()
    .references(() => teams.id),
  role: varchar('role', { length: 50 }).notNull(),
  joinedAt: timestamp('joined_at').notNull().defaultNow(),
});

export const activityLogs = pgTable('activity_logs', {
  id: serial('id').primaryKey(),
  teamId: integer('team_id')
    .notNull()
    .references(() => teams.id),
  userId: integer('user_id').references(() => users.id),
  action: text('action').notNull(),
  timestamp: timestamp('timestamp').notNull().defaultNow(),
  ipAddress: varchar('ip_address', { length: 45 }),
});

export const invitations = pgTable('invitations', {
  id: serial('id').primaryKey(),
  teamId: integer('team_id')
    .notNull()
    .references(() => teams.id),
  email: varchar('email', { length: 255 }).notNull(),
  role: varchar('role', { length: 50 }).notNull(),
  invitedBy: integer('invited_by')
    .notNull()
    .references(() => users.id),
  invitedAt: timestamp('invited_at').notNull().defaultNow(),
  status: varchar('status', { length: 20 }).notNull().default('pending'),
});

export const teamsRelations = relations(teams, ({ many }) => ({
  teamMembers: many(teamMembers),
  activityLogs: many(activityLogs),
  invitations: many(invitations),
}));

export const usersRelations = relations(users, ({ many }) => ({
  teamMembers: many(teamMembers),
  invitationsSent: many(invitations),
}));

export const invitationsRelations = relations(invitations, ({ one }) => ({
  team: one(teams, {
    fields: [invitations.teamId],
    references: [teams.id],
  }),
  invitedBy: one(users, {
    fields: [invitations.invitedBy],
    references: [users.id],
  }),
}));

export const teamMembersRelations = relations(teamMembers, ({ one }) => ({
  user: one(users, {
    fields: [teamMembers.userId],
    references: [users.id],
  }),
  team: one(teams, {
    fields: [teamMembers.teamId],
    references: [teams.id],
  }),
}));

export const activityLogsRelations = relations(activityLogs, ({ one }) => ({
  team: one(teams, {
    fields: [activityLogs.teamId],
    references: [teams.id],
  }),
  user: one(users, {
    fields: [activityLogs.userId],
    references: [users.id],
  }),
}));

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Team = typeof teams.$inferSelect;
export type NewTeam = typeof teams.$inferInsert;
export type TeamMember = typeof teamMembers.$inferSelect;
export type NewTeamMember = typeof teamMembers.$inferInsert;
export type ActivityLog = typeof activityLogs.$inferSelect;
export type NewActivityLog = typeof activityLogs.$inferInsert;
export type Invitation = typeof invitations.$inferSelect;
export type NewInvitation = typeof invitations.$inferInsert;
export type TeamDataWithMembers = Team & {
  teamMembers: (TeamMember & {
    user: Pick<User, 'id' | 'name' | 'email'>;
  })[];
};

export enum ActivityType {
  SIGN_UP = 'SIGN_UP',
  SIGN_IN = 'SIGN_IN',
  SIGN_OUT = 'SIGN_OUT',
  UPDATE_PASSWORD = 'UPDATE_PASSWORD',
  DELETE_ACCOUNT = 'DELETE_ACCOUNT',
  UPDATE_ACCOUNT = 'UPDATE_ACCOUNT',
  CREATE_TEAM = 'CREATE_TEAM',
  REMOVE_TEAM_MEMBER = 'REMOVE_TEAM_MEMBER',
  INVITE_TEAM_MEMBER = 'INVITE_TEAM_MEMBER',
  ACCEPT_INVITATION = 'ACCEPT_INVITATION',
}

// ---------------------------------------------------------------------------
// CarbonArchitect AI
// numeric columns use mode 'number' (double precision in JS); full precision is
// stored, rounding happens only in the UI.
// ---------------------------------------------------------------------------

const num = (name: string) => numeric(name, { mode: 'number' });

export const projects = pgTable(
  'projects',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id')
      .notNull()
      .references(() => teams.id),
    name: varchar('name', { length: 200 }).notNull(),
    buildingType: varchar('building_type', { length: 100 }),
    gfaM2: num('gfa_m2'),
    /** Project-level sustainability inputs (#47, #57–#63): location, NZEB threshold, climate hazards, pathway. See lib/sustainability/inputs.ts */
    sustainability: jsonb('sustainability'),
    createdBy: integer('created_by').references(() => users.id),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('projects_team_idx').on(t.teamId)]
);

export const VARIANT_STATUSES = ['uploaded', 'matching', 'ready', 'error'] as const;
export type VariantStatus = (typeof VARIANT_STATUSES)[number];

export const variants = pgTable(
  'variants',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 200 }).notNull(),
    ifcFilename: text('ifc_filename'),
    boqFilename: text('boq_filename'),
    status: varchar('status', { length: 20 }).$type<VariantStatus>().notNull().default('uploaded'),
    statusMessage: text('status_message'),
    ifcWarning: text('ifc_warning'),
    /** Per-scenario sustainability inputs (#47, #57–#63). null = nothing entered. See lib/sustainability/inputs.ts */
    sustainability: jsonb('sustainability'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('variants_project_idx').on(t.projectId)]
);

/**
 * One import of a variant's source files (BOQ, optionally IFC). Re-importing creates a new
 * version instead of overwriting; line items, IFC elements and stored results point at the
 * version they came from. The latest version (highest version_number) is the current one.
 */
export const modelVersions = pgTable(
  'model_versions',
  {
    id: serial('id').primaryKey(),
    variantId: integer('variant_id')
      .notNull()
      .references(() => variants.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    /** "<boq>" or "<boq> + <ifc>" */
    sourceFileName: text('source_file_name').notNull(),
    /** sha256 (hex) of the BOQ bytes, or of "<boq sha256>:<ifc sha256>" when an IFC was uploaded */
    sourceFileHash: text('source_file_hash').notNull(),
    note: text('note'),
  },
  (t) => [uniqueIndex('model_versions_variant_number_uq').on(t.variantId, t.versionNumber)]
);

export const UNITS = ['m3', 'm2', 'm', 'kg', 't', 'pcs'] as const;
export type Unit = (typeof UNITS)[number];

export const lineItems = pgTable(
  'line_items',
  {
    id: serial('id').primaryKey(),
    variantId: integer('variant_id')
      .notNull()
      .references(() => variants.id, { onDelete: 'cascade' }),
    modelVersionId: integer('model_version_id').references(() => modelVersions.id, { onDelete: 'cascade' }),
    rowIndex: integer('row_index').notNull(),
    code: text('code'),
    description: text('description').notNull(),
    materialText: text('material_text').notNull(),
    quantity: num('quantity').notNull(),
    unit: varchar('unit', { length: 8 }).$type<Unit>().notNull(),
    rawUnit: text('raw_unit'),
    thicknessM: num('thickness_m'),
    /** Density stated in the BOQ (Gostota_kg_m3); see docs/DECISIONS.md */
    densityKgM3: num('density_kg_m3'),
    /** IFC GlobalId stated in the BOQ row, if any */
    ifcGlobalId: text('ifc_global_id'),
    elementType: text('element_type'),
    /** Where the quantity came from; see QUANTITY_SOURCES. Display/provenance only. */
    source: varchar('source', { length: 20 }).$type<QuantitySource>().notNull(),
    rawJson: jsonb('raw_json').notNull(),
  },
  (t) => [index('line_items_variant_idx').on(t.variantId), index('line_items_version_idx').on(t.modelVersionId)]
);

/**
 * Layers of a line item (issue #2): from an IFC layer set (IfcMaterialLayerSetUsage, quantity =
 * element area × layer thickness) or from an Excel build-up row split by the LLM (`split_layers`)
 * and confirmed by the user. Quantities are computed by lib/layers/layers.ts. Only confirmed layers
 * are used; a line with confirmed layers is matched and calculated per layer and its total is the
 * sum of its layers. Each layer carries its own EPD match (same fields as `matches`).
 */
export const layers = pgTable(
  'layers',
  {
    id: serial('id').primaryKey(),
    lineItemId: integer('line_item_id')
      .notNull()
      .references(() => lineItems.id, { onDelete: 'cascade' }),
    modelVersionId: integer('model_version_id').references(() => modelVersions.id, { onDelete: 'cascade' }),
    ifcElementGlobalId: text('ifc_element_global_id'),
    /** 1-based, in build-up order */
    layerIndex: integer('layer_index').notNull(),
    materialText: text('material_text').notNull(),
    thicknessM: num('thickness_m'),
    quantity: num('quantity').notNull(),
    unit: varchar('unit', { length: 8 }).$type<Unit>().notNull(),
    /** Where the layer quantity came from (`ifc` or `excel`); see QUANTITY_SOURCES. */
    source: varchar('source', { length: 20 }).$type<QuantitySource>().notNull(),
    /** false = proposed split waiting for the user; never used in calculations until true */
    confirmed: boolean('confirmed').notNull().default(false),
    epdId: integer('epd_id').references(() => epds.id),
    confidence: real('confidence').notNull().default(0),
    reasoning: text('reasoning'),
    /** null = not matched yet */
    matchStatus: varchar('match_status', { length: 20 }).$type<MatchStatus>(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('layers_line_item_index_uq').on(t.lineItemId, t.layerIndex),
    index('layers_version_idx').on(t.modelVersionId),
  ]
);

export const ifcElements = pgTable(
  'ifc_elements',
  {
    id: serial('id').primaryKey(),
    variantId: integer('variant_id')
      .notNull()
      .references(() => variants.id, { onDelete: 'cascade' }),
    modelVersionId: integer('model_version_id').references(() => modelVersions.id, { onDelete: 'cascade' }),
    globalId: text('global_id').notNull(),
    ifcType: text('ifc_type').notNull(),
    name: text('name'),
    tag: text('tag'),
    materialNames: text('material_names').array().notNull(),
    volumeM3: num('volume_m3'),
    areaM2: num('area_m2'),
    /** IfcBuildingStorey name (via IfcRelContainedInSpatialStructure) */
    storeyName: text('storey_name'),
    /** Storey elevation in metres */
    storeyElevation: num('storey_elevation'),
    /** Pset_*Common.ThermalTransmittance (W/m²K) as stated in the model, if any (#59) */
    thermalTransmittance: num('thermal_transmittance'),
    /** Material layer set with thermal conductivity from IfcMaterialProperties, if any (#59) */
    materialLayers: jsonb('material_layers').$type<{ materialName: string; thicknessM: number; thermalConductivity: number | null }[]>(),
    lineItemId: integer('line_item_id').references(() => lineItems.id, { onDelete: 'set null' }),
    linkMethod: varchar('link_method', { length: 20 }),
  },
  (t) => [
    index('ifc_elements_variant_idx').on(t.variantId),
    index('ifc_elements_version_idx').on(t.modelVersionId),
    /** elements keep their IFC GlobalId across versions, so a later diff can join on it */
    index('ifc_elements_global_id_idx').on(t.globalId),
  ]
);

export const EPD_SOURCES = ['quarry', 'soda4lca', 'pdf', 'fallback'] as const;
export type EpdSource = (typeof EPD_SOURCES)[number];

export const epds = pgTable(
  'epds',
  {
    id: serial('id').primaryKey(),
    source: varchar('source', { length: 20 }).$type<EpdSource>().notNull(),
    externalId: text('external_id').notNull(),
    productName: text('product_name').notNull(),
    manufacturer: text('manufacturer'),
    /** ISO 3166-1 alpha-2 country of the manufacturer (Quarry company) or production location (soda4LCA) */
    manufacturerCountry: varchar('manufacturer_country', { length: 2 }),
    category: text('category'),
    declaredUnit: text('declared_unit').notNull(),
    declaredUnitAmount: num('declared_unit_amount').notNull().default(1),
    densityKgM3: num('density_kg_m3'),
    validUntil: text('valid_until'),
    sourceUrl: text('source_url'),
    pdfPage: integer('pdf_page'),
    /** EPD registration number as printed (e.g. "EPD-IES-0011233:002"); this is the EPD number */
    documentCode: text('document_code'),
    /** Programme operator / scheme that published the EPD (e.g. IBU, EPD Norge, ITB, ZAG, The International EPD System) */
    scheme: text('scheme'),
    /** 'EN 15804+A1' | 'EN 15804+A2'; null when the source does not say */
    standard: varchar('standard', { length: 20 }).$type<EpdStandard>(),
    referenceYear: integer('reference_year'),
    /** ISO date YYYY-MM-DD */
    publicationDate: text('publication_date'),
    qualityFlags: text('quality_flags').array().notNull().default([]),
    /** Team that uploaded a PDF EPD (null for shared Quarry data) */
    teamId: integer('team_id').references(() => teams.id),
    confirmed: boolean('confirmed').notNull().default(true),
    rawJson: jsonb('raw_json').notNull(),
    /** Format of the registry payload in `raw_json` / `epd_versions.raw_payload` ('json' or 'xml') */
    rawFormat: varchar('raw_format', { length: 8 }).$type<EpdRawFormat>().notNull().default('json'),
    /**
     * When the current dataset version was retrieved. Changes only when the content hash changes,
     * so it is the dataset version that `results.epd_version` records (#19, #20).
     */
    fetchedAt: timestamp('fetched_at').notNull().defaultNow(),
    /** sha256 of the EPD content (lib/epd/knowledge-base.ts); null for rows cached before #20 until refreshed */
    contentHash: text('content_hash'),
    /** Number of the current dataset version (epd_versions.version_number) */
    versionNumber: integer('version_number').notNull().default(1),
    /** Last time the registry was asked for this EPD (insert, re-fetch or refresh), changed or not */
    checkedAt: timestamp('checked_at'),
  },
  (t) => [uniqueIndex('epds_source_external_uq').on(t.source, t.externalId)]
);

export const EPD_RAW_FORMATS = ['json', 'xml'] as const;
export type EpdRawFormat = (typeof EPD_RAW_FORMATS)[number];

/**
 * Append-only dataset versions of a cached EPD (#20). A new row is written only when the content
 * hash changes; `epds` always holds the latest version's values. `retrieved_at` equals the
 * `epds.fetched_at` of that version, so `results.(epd_id, epd_version)` points at exactly one row here.
 */
export const epdVersions = pgTable(
  'epd_versions',
  {
    id: serial('id').primaryKey(),
    epdId: integer('epd_id')
      .notNull()
      .references(() => epds.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    retrievedAt: timestamp('retrieved_at').notNull(),
    /** null only for versions backfilled by migration 0010 until the first refresh fills it in */
    contentHash: text('content_hash'),
    /** Registry (`epds.source`) and its id are on the parent row; these are the version's own provenance */
    sourceUrl: text('source_url'),
    validUntil: text('valid_until'),
    rawFormat: varchar('raw_format', { length: 8 }).$type<EpdRawFormat>().notNull().default('json'),
    /** The raw registry payload as received (JSON text or XML) */
    rawPayload: text('raw_payload').notNull(),
    /** Normalized values of this version: EPD fields, `stages`, `split`, `stagePages` (EpdVersionRecord) */
    record: jsonb('record').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('epd_versions_epd_number_uq').on(t.epdId, t.versionNumber),
    index('epd_versions_epd_retrieved_idx').on(t.epdId, t.retrievedAt),
  ]
);

export const EPD_STANDARDS = ['EN 15804+A1', 'EN 15804+A2'] as const;
export type EpdStandard = (typeof EPD_STANDARDS)[number];

export const STAGES = [
  'A1-A3', 'A4', 'A5',
  'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7',
  'C1', 'C2', 'C3', 'C4',
  'D',
] as const;
export type Stage = (typeof STAGES)[number];

export const epdStageValues = pgTable(
  'epd_stage_values',
  {
    id: serial('id').primaryKey(),
    epdId: integer('epd_id')
      .notNull()
      .references(() => epds.id, { onDelete: 'cascade' }),
    stage: varchar('stage', { length: 8 }).$type<Stage>().notNull(),
    gwpTotal: num('gwp_total').notNull(),
    /** EN 15804+A2 split of GWP-total; null when the EPD does not declare it (always for +A1) */
    gwpFossil: num('gwp_fossil'),
    gwpBiogenic: num('gwp_biogenic'),
    gwpLuluc: num('gwp_luluc'),
    pdfPage: integer('pdf_page'),
  },
  (t) => [uniqueIndex('epd_stage_uq').on(t.epdId, t.stage)]
);

export const matchCache = pgTable('match_cache', {
  normalizedMaterialText: text('normalized_material_text').primaryKey(),
  epdId: integer('epd_id').references(() => epds.id, { onDelete: 'cascade' }),
  confidence: real('confidence').notNull(),
  reasoning: text('reasoning'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const MATCH_STATUSES = ['auto', 'confirmed', 'rejected', 'needs_review', 'no_match'] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];

export const matches = pgTable('matches', {
  id: serial('id').primaryKey(),
  lineItemId: integer('line_item_id')
    .notNull()
    .unique()
    .references(() => lineItems.id, { onDelete: 'cascade' }),
  epdId: integer('epd_id').references(() => epds.id),
  confidence: real('confidence').notNull().default(0),
  conversionFactor: num('conversion_factor'),
  conversionNote: text('conversion_note'),
  reasoning: text('reasoning'),
  status: varchar('status', { length: 20 }).$type<MatchStatus>().notNull(),
  /** status chosen by matching/user, before conversion checks downgrade it */
  decidedStatus: varchar('decided_status', { length: 20 }).$type<MatchStatus>(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

/**
 * Calculated kg CO₂e per line and stage, scoped to a model version. Append-only: recalculating
 * a version inserts new rows and marks the rows they replace (same version) as superseded
 * (`is_current = false`); values are never changed or deleted, and other versions' rows are not
 * touched. Line items belong to one version, so "one current row per line and stage" is also
 * one per version. Totals and comparisons read `is_current` rows of the latest version only.
 */
export const results = pgTable(
  'results',
  {
    id: serial('id').primaryKey(),
    variantId: integer('variant_id')
      .notNull()
      .references(() => variants.id, { onDelete: 'cascade' }),
    lineItemId: integer('line_item_id')
      .notNull()
      .references(() => lineItems.id, { onDelete: 'cascade' }),
    modelVersionId: integer('model_version_id').references(() => modelVersions.id, { onDelete: 'cascade' }),
    stage: varchar('stage', { length: 8 }).$type<Stage>().notNull(),
    kgCo2e: num('kg_co2e').notNull(),
    calcVersion: varchar('calc_version', { length: 20 }).notNull(),
    /** METHOD_VERSION in lib/calc/engine.ts; 'unstamped' for rows written before stamping existed */
    methodVersion: varchar('method_version', { length: 40 }).notNull().default('unstamped'),
    /** EPD used for this value */
    epdId: integer('epd_id').references(() => epds.id),
    /** Dataset version of that EPD (its `fetched_at` at calculation time = epd_versions.retrieved_at) */
    epdVersion: timestamp('epd_version'),
    isCurrent: boolean('is_current').notNull().default(true),
    /** Row that replaced this one (same line and stage); null while current or when the line dropped out */
    supersededBy: integer('superseded_by'),
    supersededAt: timestamp('superseded_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('results_variant_idx').on(t.variantId),
    index('results_version_idx').on(t.modelVersionId),
    uniqueIndex('results_current_line_stage_uq').on(t.lineItemId, t.stage).where(sql`${t.isCurrent}`),
  ]
);

export const materialPrices = pgTable(
  'material_prices',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id')
      .notNull()
      .references(() => teams.id),
    materialKey: text('material_key').notNull(),
    unit: varchar('unit', { length: 8 }).notNull(),
    eurPerUnit: num('eur_per_unit').notNull(),
  },
  (t) => [uniqueIndex('material_prices_team_key_uq').on(t.teamId, t.materialKey)]
);

export const receipts = pgTable('receipts', {
  id: serial('id').primaryKey(),
  variantId: integer('variant_id')
    .notNull()
    .references(() => variants.id, { onDelete: 'cascade' }),
  payload: jsonb('payload').notNull(),
  sha256: text('sha256').notNull(),
  hmac: text('hmac'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  verifyPaid: boolean('verify_paid').notNull().default(false),
});

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/** The uploaded IFC model, kept so it can be shown in 3D. One per variant. */
export const variantModels = pgTable('variant_models', {
  variantId: integer('variant_id')
    .primaryKey()
    .references(() => variants.id, { onDelete: 'cascade' }),
  filename: text('filename').notNull(),
  data: bytea('data').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

/**
 * Annual delivered energy of a variant for the whole-life comparison (#16), one row per end use
 * and carrier. Entered by the user (IFC data cannot give energy use). `factor_kg_per_kwh` overrides
 * the default in `lib/calc/wholelife-config.ts`; null = use the default.
 */
export const variantEnergy = pgTable(
  'variant_energy',
  {
    id: serial('id').primaryKey(),
    variantId: integer('variant_id')
      .notNull()
      .references(() => variants.id, { onDelete: 'cascade' }),
    endUse: varchar('end_use', { length: 20 }).notNull(),
    carrier: varchar('carrier', { length: 30 }).notNull(),
    kwhPerYear: num('kwh_per_year').notNull(),
    factorKgPerKwh: num('factor_kg_per_kwh'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('variant_energy_uq').on(t.variantId, t.endUse, t.carrier)]
);

// ---------------------------------------------------------------------------
// Certification Intelligence (LEED v5 readiness). The certification catalog (criteria, points,
// rules) is versioned code in lib/certification/catalogs; these tables hold only project-side
// state. Nothing here records an official certification unless an official decision is supplied.
// ---------------------------------------------------------------------------

/** One readiness assessment of a project against one certification scheme. */
export const certificationAssessments = pgTable(
  'certification_assessments',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** Scheme id from lib/certification/catalogs, e.g. 'leed-v5-bdc-nc' */
    schemeId: varchar('scheme_id', { length: 40 }).notNull(),
    /** Catalog version the assessment was last evaluated with */
    catalogVersion: varchar('catalog_version', { length: 60 }).notNull(),
    /** Desired level key, e.g. 'gold'; null = none chosen */
    targetLevel: varchar('target_level', { length: 20 }),
    /** Variant assessed as the design (MRp2/MRc2 proposed) */
    designVariantId: integer('design_variant_id').references(() => variants.id, { onDelete: 'set null' }),
    /** Variant used as the reduction baseline (MRc2) */
    baselineVariantId: integer('baseline_variant_id').references(() => variants.id, { onDelete: 'set null' }),
    /** Demo/test data, never a real project assessment */
    isDemo: boolean('is_demo').notNull().default(false),
    createdBy: integer('created_by').references(() => users.id),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('certification_assessments_project_scheme_uq').on(t.projectId, t.schemeId)]
);

/** User-entered state of one criterion (declarations, chosen pathways, structured answers, official result). */
export const criterionAssessments = pgTable(
  'criterion_assessments',
  {
    id: serial('id').primaryKey(),
    assessmentId: integer('assessment_id')
      .notNull()
      .references(() => certificationAssessments.id, { onDelete: 'cascade' }),
    criterionCode: varchar('criterion_code', { length: 20 }).notNull(),
    notApplicable: boolean('not_applicable').notNull().default(false),
    notApplicableReason: text('not_applicable_reason'),
    selectedPathways: text('selected_pathways').array().notNull().default([]),
    /** User-declared points (unverified) */
    declaredPoints: integer('declared_points'),
    declaredNote: text('declared_note'),
    declaredBy: integer('declared_by').references(() => users.id),
    expertReviewRequested: boolean('expert_review_requested').notNull().default(false),
    markedNotMet: boolean('marked_not_met').notNull().default(false),
    /** Officially awarded points; only set together with an official decision reference */
    officialPoints: integer('official_points'),
    officialReference: text('official_reference'),
    /** Criterion-specific structured inputs (e.g. MRp2 scope answers and hotspot strategies) */
    data: jsonb('data').notNull().default({}),
    updatedBy: integer('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('criterion_assessments_uq').on(t.assessmentId, t.criterionCode)]
);

export const EVIDENCE_TYPES = ['document', 'structured_data', 'declaration', 'official_decision'] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];
export const EVIDENCE_VERIFICATIONS = ['submitted', 'accepted', 'rejected', 'needs_review'] as const;
export type EvidenceVerification = (typeof EVIDENCE_VERIFICATIONS)[number];

/** Evidence attached to a criterion requirement. The original file is kept unchanged. */
export const assessmentEvidence = pgTable(
  'assessment_evidence',
  {
    id: serial('id').primaryKey(),
    assessmentId: integer('assessment_id')
      .notNull()
      .references(() => certificationAssessments.id, { onDelete: 'cascade' }),
    criterionCode: varchar('criterion_code', { length: 20 }).notNull(),
    requirementId: varchar('requirement_id', { length: 60 }),
    evidenceType: varchar('evidence_type', { length: 20 }).$type<EvidenceType>().notNull(),
    filename: text('filename'),
    mimeType: varchar('mime_type', { length: 100 }),
    sizeBytes: integer('size_bytes'),
    sha256: text('sha256'),
    data: bytea('data'),
    /** Values extracted by AI or typed by a user; unverified until reviewed */
    extractedValues: jsonb('extracted_values'),
    sourcePage: integer('source_page'),
    declaration: text('declaration'),
    verification: varchar('verification', { length: 20 }).$type<EvidenceVerification>().notNull().default('submitted'),
    reviewerId: integer('reviewer_id').references(() => users.id),
    reviewedAt: timestamp('reviewed_at'),
    reviewNote: text('review_note'),
    uploadedBy: integer('uploaded_by').references(() => users.id),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('assessment_evidence_assessment_idx').on(t.assessmentId, t.criterionCode)]
);

/** State of a generated action (the actions themselves are derived by lib/certification/recommend.ts). */
export const certificationActions = pgTable(
  'certification_actions',
  {
    id: serial('id').primaryKey(),
    assessmentId: integer('assessment_id')
      .notNull()
      .references(() => certificationAssessments.id, { onDelete: 'cascade' }),
    actionKey: varchar('action_key', { length: 120 }).notNull(),
    /** 'open' | 'done' | 'dismissed'. Done does not mean the requirement is met. */
    status: varchar('status', { length: 20 }).notNull().default('open'),
    note: text('note'),
    updatedBy: integer('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('certification_actions_uq').on(t.assessmentId, t.actionKey)]
);

/** Append-only change log of an assessment (inputs and evaluated status changes). */
export const assessmentHistory = pgTable(
  'assessment_history',
  {
    id: serial('id').primaryKey(),
    assessmentId: integer('assessment_id')
      .notNull()
      .references(() => certificationAssessments.id, { onDelete: 'cascade' }),
    criterionCode: varchar('criterion_code', { length: 20 }),
    event: varchar('event', { length: 40 }).notNull(),
    detail: jsonb('detail').notNull().default({}),
    catalogVersion: varchar('catalog_version', { length: 60 }),
    userId: integer('user_id').references(() => users.id),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('assessment_history_assessment_idx').on(t.assessmentId, t.createdAt)]
);

/**
 * Personal API tokens for the MCP endpoint (/api/mcp). Only the SHA-256 of the token is stored;
 * the plaintext is shown once on creation. A token acts as its user within its team.
 */
export const apiTokens = pgTable(
  'api_tokens',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 100 }).notNull(),
    /** hex SHA-256 of the full token */
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
    /** first characters of the token, shown in the UI to tell tokens apart */
    prefix: varchar('prefix', { length: 16 }).notNull(),
    lastUsedAt: timestamp('last_used_at'),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('api_tokens_team_idx').on(t.teamId)]
);

export type ApiToken = typeof apiTokens.$inferSelect;

export type CertificationAssessmentRow = typeof certificationAssessments.$inferSelect;
export type CriterionAssessmentRow = typeof criterionAssessments.$inferSelect;
export type AssessmentEvidenceRow = typeof assessmentEvidence.$inferSelect;
export type CertificationActionRow = typeof certificationActions.$inferSelect;
export type AssessmentHistoryRow = typeof assessmentHistory.$inferSelect;

export type Project = typeof projects.$inferSelect;
export type Variant = typeof variants.$inferSelect;
export type ModelVersion = typeof modelVersions.$inferSelect;
export type LineItem = typeof lineItems.$inferSelect;
export type NewLineItem = typeof lineItems.$inferInsert;
export type Layer = typeof layers.$inferSelect;
export type NewLayer = typeof layers.$inferInsert;
export type IfcElement = typeof ifcElements.$inferSelect;
export type Epd = typeof epds.$inferSelect;
export type NewEpd = typeof epds.$inferInsert;
export type EpdStageValue = typeof epdStageValues.$inferSelect;
export type EpdVersion = typeof epdVersions.$inferSelect;
export type Match = typeof matches.$inferSelect;
export type Receipt = typeof receipts.$inferSelect;
export type ResultRow = typeof results.$inferSelect;
export type VariantEnergy = typeof variantEnergy.$inferSelect;
