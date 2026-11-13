CREATE TABLE "epd_stage_values" (
	"id" serial PRIMARY KEY NOT NULL,
	"epd_id" integer NOT NULL,
	"stage" varchar(8) NOT NULL,
	"gwp_total" numeric NOT NULL,
	"pdf_page" integer
);
--> statement-breakpoint
CREATE TABLE "epds" (
	"id" serial PRIMARY KEY NOT NULL,
	"source" varchar(20) NOT NULL,
	"external_id" text NOT NULL,
	"product_name" text NOT NULL,
	"manufacturer" text,
	"category" text,
	"declared_unit" text NOT NULL,
	"declared_unit_amount" numeric DEFAULT 1 NOT NULL,
	"density_kg_m3" numeric,
	"valid_until" text,
	"source_url" text,
	"pdf_page" integer,
	"document_code" text,
	"quality_flags" text[] DEFAULT '{}' NOT NULL,
	"team_id" integer,
	"confirmed" boolean DEFAULT true NOT NULL,
	"raw_json" jsonb NOT NULL,
	"fetched_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ifc_elements" (
	"id" serial PRIMARY KEY NOT NULL,
	"variant_id" integer NOT NULL,
	"global_id" text NOT NULL,
	"ifc_type" text NOT NULL,
	"name" text,
	"tag" text,
	"material_names" text[] NOT NULL,
	"volume_m3" numeric,
	"area_m2" numeric,
	"line_item_id" integer,
	"link_method" varchar(20)
);
--> statement-breakpoint
CREATE TABLE "line_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"variant_id" integer NOT NULL,
	"row_index" integer NOT NULL,
	"code" text,
	"description" text NOT NULL,
	"material_text" text NOT NULL,
	"quantity" numeric NOT NULL,
	"unit" varchar(8) NOT NULL,
	"raw_unit" text,
	"thickness_m" numeric,
	"density_kg_m3" numeric,
	"ifc_global_id" text,
	"element_type" text,
	"raw_json" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match_cache" (
	"normalized_material_text" text PRIMARY KEY NOT NULL,
	"epd_id" integer,
	"confidence" real NOT NULL,
	"reasoning" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "matches" (
	"id" serial PRIMARY KEY NOT NULL,
	"line_item_id" integer NOT NULL,
	"epd_id" integer,
	"confidence" real DEFAULT 0 NOT NULL,
	"conversion_factor" numeric,
	"conversion_note" text,
	"reasoning" text,
	"status" varchar(20) NOT NULL,
	"decided_status" varchar(20),
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "matches_line_item_id_unique" UNIQUE("line_item_id")
);
--> statement-breakpoint
CREATE TABLE "material_prices" (
	"id" serial PRIMARY KEY NOT NULL,
	"team_id" integer NOT NULL,
	"material_key" text NOT NULL,
	"unit" varchar(8) NOT NULL,
	"eur_per_unit" numeric NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" serial PRIMARY KEY NOT NULL,
	"team_id" integer NOT NULL,
	"name" varchar(200) NOT NULL,
	"building_type" varchar(100),
	"gfa_m2" numeric,
	"created_by" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "receipts" (
	"id" serial PRIMARY KEY NOT NULL,
	"variant_id" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"sha256" text NOT NULL,
	"hmac" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"verify_paid" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "results" (
	"id" serial PRIMARY KEY NOT NULL,
	"variant_id" integer NOT NULL,
	"line_item_id" integer NOT NULL,
	"stage" varchar(8) NOT NULL,
	"kg_co2e" numeric NOT NULL,
	"calc_version" varchar(20) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "variants" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" integer NOT NULL,
	"name" varchar(200) NOT NULL,
	"ifc_filename" text,
	"boq_filename" text,
	"status" varchar(20) DEFAULT 'uploaded' NOT NULL,
	"status_message" text,
	"ifc_warning" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "epd_stage_values" ADD CONSTRAINT "epd_stage_values_epd_id_epds_id_fk" FOREIGN KEY ("epd_id") REFERENCES "public"."epds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "epds" ADD CONSTRAINT "epds_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ifc_elements" ADD CONSTRAINT "ifc_elements_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ifc_elements" ADD CONSTRAINT "ifc_elements_line_item_id_line_items_id_fk" FOREIGN KEY ("line_item_id") REFERENCES "public"."line_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "line_items" ADD CONSTRAINT "line_items_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_cache" ADD CONSTRAINT "match_cache_epd_id_epds_id_fk" FOREIGN KEY ("epd_id") REFERENCES "public"."epds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_line_item_id_line_items_id_fk" FOREIGN KEY ("line_item_id") REFERENCES "public"."line_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_epd_id_epds_id_fk" FOREIGN KEY ("epd_id") REFERENCES "public"."epds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_prices" ADD CONSTRAINT "material_prices_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "results" ADD CONSTRAINT "results_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "results" ADD CONSTRAINT "results_line_item_id_line_items_id_fk" FOREIGN KEY ("line_item_id") REFERENCES "public"."line_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variants" ADD CONSTRAINT "variants_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "epd_stage_uq" ON "epd_stage_values" USING btree ("epd_id","stage");--> statement-breakpoint
CREATE UNIQUE INDEX "epds_source_external_uq" ON "epds" USING btree ("source","external_id");--> statement-breakpoint
CREATE INDEX "ifc_elements_variant_idx" ON "ifc_elements" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "line_items_variant_idx" ON "line_items" USING btree ("variant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "material_prices_team_key_uq" ON "material_prices" USING btree ("team_id","material_key");--> statement-breakpoint
CREATE INDEX "projects_team_idx" ON "projects" USING btree ("team_id");--> statement-breakpoint
CREATE INDEX "results_variant_idx" ON "results" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "variants_project_idx" ON "variants" USING btree ("project_id");