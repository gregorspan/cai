ALTER TABLE "epd_stage_values" ADD COLUMN "gwp_fossil" numeric;--> statement-breakpoint
ALTER TABLE "epd_stage_values" ADD COLUMN "gwp_biogenic" numeric;--> statement-breakpoint
ALTER TABLE "epd_stage_values" ADD COLUMN "gwp_luluc" numeric;--> statement-breakpoint
ALTER TABLE "epds" ADD COLUMN "scheme" text;--> statement-breakpoint
ALTER TABLE "epds" ADD COLUMN "standard" varchar(20);--> statement-breakpoint
ALTER TABLE "epds" ADD COLUMN "reference_year" integer;--> statement-breakpoint
ALTER TABLE "epds" ADD COLUMN "publication_date" text;