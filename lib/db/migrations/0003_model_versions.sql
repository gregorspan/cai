CREATE TABLE "model_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"variant_id" integer NOT NULL,
	"version_number" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"source_file_name" text NOT NULL,
	"source_file_hash" text NOT NULL,
	"note" text
);
--> statement-breakpoint
ALTER TABLE "ifc_elements" ADD COLUMN "model_version_id" integer;--> statement-breakpoint
ALTER TABLE "line_items" ADD COLUMN "model_version_id" integer;--> statement-breakpoint
ALTER TABLE "results" ADD COLUMN "model_version_id" integer;--> statement-breakpoint
ALTER TABLE "model_versions" ADD CONSTRAINT "model_versions_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "model_versions_variant_number_uq" ON "model_versions" USING btree ("variant_id","version_number");--> statement-breakpoint
ALTER TABLE "ifc_elements" ADD CONSTRAINT "ifc_elements_model_version_id_model_versions_id_fk" FOREIGN KEY ("model_version_id") REFERENCES "public"."model_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "line_items" ADD CONSTRAINT "line_items_model_version_id_model_versions_id_fk" FOREIGN KEY ("model_version_id") REFERENCES "public"."model_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "results" ADD CONSTRAINT "results_model_version_id_model_versions_id_fk" FOREIGN KEY ("model_version_id") REFERENCES "public"."model_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ifc_elements_version_idx" ON "ifc_elements" USING btree ("model_version_id");--> statement-breakpoint
CREATE INDEX "ifc_elements_global_id_idx" ON "ifc_elements" USING btree ("global_id");--> statement-breakpoint
CREATE INDEX "line_items_version_idx" ON "line_items" USING btree ("model_version_id");--> statement-breakpoint
CREATE INDEX "results_version_idx" ON "results" USING btree ("model_version_id");--> statement-breakpoint
-- Backfill: every existing variant becomes version 1 of itself. The source bytes were not kept
-- for BOQs, so the hash is marked as unknown instead of being guessed.
INSERT INTO "model_versions" ("variant_id", "version_number", "created_at", "source_file_name", "source_file_hash", "note")
SELECT "id", 1, "created_at",
  COALESCE("boq_filename", '(unknown)') || COALESCE(' + ' || "ifc_filename", ''),
  'unknown',
  'Created by migration 0003 from the import that existed before versioning'
FROM "variants";--> statement-breakpoint
UPDATE "line_items" li SET "model_version_id" = mv."id" FROM "model_versions" mv WHERE mv."variant_id" = li."variant_id" AND li."model_version_id" IS NULL;--> statement-breakpoint
UPDATE "ifc_elements" e SET "model_version_id" = mv."id" FROM "model_versions" mv WHERE mv."variant_id" = e."variant_id" AND e."model_version_id" IS NULL;--> statement-breakpoint
UPDATE "results" r SET "model_version_id" = mv."id" FROM "model_versions" mv WHERE mv."variant_id" = r."variant_id" AND r."model_version_id" IS NULL;
