ALTER TABLE "ifc_elements" ADD COLUMN "thermal_transmittance" numeric;--> statement-breakpoint
ALTER TABLE "ifc_elements" ADD COLUMN "material_layers" jsonb;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "sustainability" jsonb;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "sustainability" jsonb;