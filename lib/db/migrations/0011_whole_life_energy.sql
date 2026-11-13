CREATE TABLE "variant_energy" (
	"id" serial PRIMARY KEY NOT NULL,
	"variant_id" integer NOT NULL,
	"end_use" varchar(20) NOT NULL,
	"carrier" varchar(30) NOT NULL,
	"kwh_per_year" numeric NOT NULL,
	"factor_kg_per_kwh" numeric,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "variant_energy" ADD CONSTRAINT "variant_energy_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "variant_energy_uq" ON "variant_energy" USING btree ("variant_id","end_use","carrier");