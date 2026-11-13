ALTER TABLE "results" ADD COLUMN "method_version" varchar(40) DEFAULT 'unstamped' NOT NULL;--> statement-breakpoint
ALTER TABLE "results" ADD COLUMN "epd_id" integer;--> statement-breakpoint
ALTER TABLE "results" ADD COLUMN "epd_version" timestamp;--> statement-breakpoint
ALTER TABLE "results" ADD COLUMN "is_current" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "results" ADD COLUMN "superseded_by" integer;--> statement-breakpoint
ALTER TABLE "results" ADD COLUMN "superseded_at" timestamp;--> statement-breakpoint
ALTER TABLE "results" ADD CONSTRAINT "results_epd_id_epds_id_fk" FOREIGN KEY ("epd_id") REFERENCES "public"."epds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "results_current_line_stage_uq" ON "results" USING btree ("line_item_id","stage") WHERE "results"."is_current";