-- Manufacturer country (#6), uppercase ISO alpha-2. Backfilled from the stored source answer with the
-- same rules as the normalizers: Quarry = product company, then the document's company
-- (manufacturerCountry() in lib/quarry/normalize.ts); soda4LCA = ILCD production location
-- (lib/epd/soda4lca-normalize.ts). Anything that is not a two-letter country code stays null.
ALTER TABLE "epds" ADD COLUMN "manufacturer_country" varchar(2);--> statement-breakpoint
UPDATE "epds" SET "manufacturer_country" = c.code FROM (
  SELECT "id", upper(btrim(CASE
    WHEN "source" = 'quarry' THEN coalesce(nullif(btrim("raw_json"->'product'->'company'->>'country'), ''), "raw_json"->'document'->'company'->>'country')
    WHEN "source" = 'soda4lca' THEN "raw_json"->>'location'
  END)) AS code
  FROM "epds"
) AS c WHERE c."id" = "epds"."id" AND c.code ~ '^[A-Z]{2}$' AND c.code NOT IN ('EU', 'UN', 'XX', 'ZZ');
