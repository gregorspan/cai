-- Quantity source (#18). Added nullable, backfilled, then made NOT NULL.
-- Backfill mirrors inferQuantitySource() in lib/import/quantity-source.ts:
-- quantities read from an IFC file are 'ifc', everything else was read from the BOQ spreadsheet ('excel').
ALTER TABLE "line_items" ADD COLUMN "source" varchar(20);--> statement-breakpoint
UPDATE "line_items" AS li SET "source" = CASE WHEN lower(coalesce(v."boq_filename", '')) ~ '\.(ifc|ifczip|ifcxml)$' THEN 'ifc' ELSE 'excel' END FROM "variants" AS v WHERE v."id" = li."variant_id";--> statement-breakpoint
UPDATE "line_items" SET "source" = 'excel' WHERE "source" IS NULL;--> statement-breakpoint
ALTER TABLE "line_items" ALTER COLUMN "source" SET NOT NULL;
