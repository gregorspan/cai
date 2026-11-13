CREATE TABLE "epd_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"epd_id" integer NOT NULL,
	"version_number" integer NOT NULL,
	"retrieved_at" timestamp NOT NULL,
	"content_hash" text,
	"source_url" text,
	"valid_until" text,
	"raw_format" varchar(8) DEFAULT 'json' NOT NULL,
	"raw_payload" text NOT NULL,
	"record" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "epds" ADD COLUMN "raw_format" varchar(8) DEFAULT 'json' NOT NULL;--> statement-breakpoint
ALTER TABLE "epds" ADD COLUMN "content_hash" text;--> statement-breakpoint
ALTER TABLE "epds" ADD COLUMN "version_number" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "epds" ADD COLUMN "checked_at" timestamp;--> statement-breakpoint
ALTER TABLE "epd_versions" ADD CONSTRAINT "epd_versions_epd_id_epds_id_fk" FOREIGN KEY ("epd_id") REFERENCES "public"."epds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "epd_versions_epd_number_uq" ON "epd_versions" USING btree ("epd_id","version_number");--> statement-breakpoint
CREATE INDEX "epd_versions_epd_retrieved_idx" ON "epd_versions" USING btree ("epd_id","retrieved_at");--> statement-breakpoint
-- Backfill (#20): every EPD cached before the knowledge base becomes version 1 of itself, with
-- retrieved_at = fetched_at (the dataset version results already record). content_hash stays null
-- until the first re-fetch or refresh computes it from the stored values (no new version if equal).
UPDATE "epds" SET "checked_at" = "fetched_at" WHERE "checked_at" IS NULL;--> statement-breakpoint
INSERT INTO "epd_versions" ("epd_id", "version_number", "retrieved_at", "content_hash", "source_url", "valid_until", "raw_format", "raw_payload", "record")
SELECT
	e."id", 1, e."fetched_at", NULL, e."source_url", e."valid_until", 'json', e."raw_json"::text,
	jsonb_build_object(
		'source', e."source", 'externalId', e."external_id", 'productName', e."product_name",
		'manufacturer', e."manufacturer", 'manufacturerCountry', e."manufacturer_country", 'category', e."category",
		'declaredUnit', e."declared_unit", 'declaredUnitAmount', e."declared_unit_amount", 'densityKgM3', e."density_kg_m3",
		'validUntil', e."valid_until", 'sourceUrl', e."source_url", 'pdfPage', e."pdf_page",
		'documentCode', e."document_code", 'scheme', e."scheme", 'standard', e."standard",
		'referenceYear', e."reference_year", 'publicationDate', e."publication_date", 'qualityFlags', to_jsonb(e."quality_flags"),
		'stages', COALESCE((SELECT jsonb_object_agg(s."stage", s."gwp_total") FROM "epd_stage_values" s WHERE s."epd_id" = e."id"), '{}'::jsonb),
		'split', COALESCE((SELECT jsonb_object_agg(s."stage", jsonb_build_object('fossil', s."gwp_fossil", 'biogenic', s."gwp_biogenic", 'luluc', s."gwp_luluc"))
			FROM "epd_stage_values" s WHERE s."epd_id" = e."id" AND (s."gwp_fossil" IS NOT NULL OR s."gwp_biogenic" IS NOT NULL OR s."gwp_luluc" IS NOT NULL)), '{}'::jsonb),
		'stagePages', COALESCE((SELECT jsonb_object_agg(s."stage", s."pdf_page") FROM "epd_stage_values" s WHERE s."epd_id" = e."id" AND s."pdf_page" IS NOT NULL), '{}'::jsonb)
	)
FROM "epds" e
WHERE NOT EXISTS (SELECT 1 FROM "epd_versions" v WHERE v."epd_id" = e."id");