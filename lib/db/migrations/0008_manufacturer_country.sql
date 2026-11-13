ALTER TABLE "epds" ADD COLUMN "manufacturer_country" varchar(2);--> statement-breakpoint
-- Backfill from the stored raw payloads (Quarry company country; soda4LCA production location).
UPDATE "epds" SET "manufacturer_country" = upper("raw_json"->'product'->'company'->>'country')
  WHERE "source" = 'quarry' AND upper("raw_json"->'product'->'company'->>'country') ~ '^[A-Z]{2}$';--> statement-breakpoint
UPDATE "epds" SET "manufacturer_country" = upper("raw_json"->>'location')
  WHERE "source" = 'soda4lca' AND upper("raw_json"->>'location') ~ '^[A-Z]{2}$';
