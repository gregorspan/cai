ALTER TABLE "epd_stage_values" ADD COLUMN "gwp_fossil" numeric;--> statement-breakpoint
ALTER TABLE "epd_stage_values" ADD COLUMN "gwp_biogenic" numeric;--> statement-breakpoint
ALTER TABLE "epd_stage_values" ADD COLUMN "gwp_luluc" numeric;--> statement-breakpoint
ALTER TABLE "epds" ADD COLUMN "scheme" text;--> statement-breakpoint
ALTER TABLE "epds" ADD COLUMN "epd_number" text;--> statement-breakpoint
ALTER TABLE "epds" ADD COLUMN "standard" varchar(16);--> statement-breakpoint
ALTER TABLE "epds" ADD COLUMN "reference_year" integer;--> statement-breakpoint
ALTER TABLE "epds" ADD COLUMN "publication_date" text;--> statement-breakpoint
ALTER TABLE "epds" ADD COLUMN "specificity" varchar(16);--> statement-breakpoint
-- Backfill (#4): the registration number was already stored as document_code.
UPDATE "epds" SET "epd_number" = "document_code" WHERE "epd_number" IS NULL;
