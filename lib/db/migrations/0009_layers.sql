CREATE TABLE "layers" (
	"id" serial PRIMARY KEY NOT NULL,
	"line_item_id" integer NOT NULL,
	"model_version_id" integer,
	"ifc_element_global_id" text,
	"layer_index" integer NOT NULL,
	"material_text" text NOT NULL,
	"thickness_m" numeric,
	"quantity" numeric NOT NULL,
	"unit" varchar(8) NOT NULL,
	"source" varchar(20) NOT NULL,
	"confirmed" boolean DEFAULT false NOT NULL,
	"epd_id" integer,
	"confidence" real DEFAULT 0 NOT NULL,
	"reasoning" text,
	"match_status" varchar(20),
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "layers" ADD CONSTRAINT "layers_line_item_id_line_items_id_fk" FOREIGN KEY ("line_item_id") REFERENCES "public"."line_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "layers" ADD CONSTRAINT "layers_model_version_id_model_versions_id_fk" FOREIGN KEY ("model_version_id") REFERENCES "public"."model_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "layers" ADD CONSTRAINT "layers_epd_id_epds_id_fk" FOREIGN KEY ("epd_id") REFERENCES "public"."epds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "layers_line_item_index_uq" ON "layers" USING btree ("line_item_id","layer_index");--> statement-breakpoint
CREATE INDEX "layers_version_idx" ON "layers" USING btree ("model_version_id");