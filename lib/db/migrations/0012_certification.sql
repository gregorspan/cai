CREATE TABLE "assessment_evidence" (
	"id" serial PRIMARY KEY NOT NULL,
	"assessment_id" integer NOT NULL,
	"criterion_code" varchar(20) NOT NULL,
	"requirement_id" varchar(60),
	"evidence_type" varchar(20) NOT NULL,
	"filename" text,
	"mime_type" varchar(100),
	"size_bytes" integer,
	"sha256" text,
	"data" "bytea",
	"extracted_values" jsonb,
	"source_page" integer,
	"declaration" text,
	"verification" varchar(20) DEFAULT 'submitted' NOT NULL,
	"reviewer_id" integer,
	"reviewed_at" timestamp,
	"review_note" text,
	"uploaded_by" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assessment_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"assessment_id" integer NOT NULL,
	"criterion_code" varchar(20),
	"event" varchar(40) NOT NULL,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"catalog_version" varchar(60),
	"user_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "certification_actions" (
	"id" serial PRIMARY KEY NOT NULL,
	"assessment_id" integer NOT NULL,
	"action_key" varchar(120) NOT NULL,
	"status" varchar(20) DEFAULT 'open' NOT NULL,
	"note" text,
	"updated_by" integer,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "certification_assessments" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" integer NOT NULL,
	"scheme_id" varchar(40) NOT NULL,
	"catalog_version" varchar(60) NOT NULL,
	"target_level" varchar(20),
	"design_variant_id" integer,
	"baseline_variant_id" integer,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_by" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "criterion_assessments" (
	"id" serial PRIMARY KEY NOT NULL,
	"assessment_id" integer NOT NULL,
	"criterion_code" varchar(20) NOT NULL,
	"not_applicable" boolean DEFAULT false NOT NULL,
	"not_applicable_reason" text,
	"selected_pathways" text[] DEFAULT '{}' NOT NULL,
	"declared_points" integer,
	"declared_note" text,
	"declared_by" integer,
	"expert_review_requested" boolean DEFAULT false NOT NULL,
	"marked_not_met" boolean DEFAULT false NOT NULL,
	"official_points" integer,
	"official_reference" text,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_by" integer,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assessment_evidence" ADD CONSTRAINT "assessment_evidence_assessment_id_certification_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."certification_assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_evidence" ADD CONSTRAINT "assessment_evidence_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_evidence" ADD CONSTRAINT "assessment_evidence_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_history" ADD CONSTRAINT "assessment_history_assessment_id_certification_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."certification_assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_history" ADD CONSTRAINT "assessment_history_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certification_actions" ADD CONSTRAINT "certification_actions_assessment_id_certification_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."certification_assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certification_actions" ADD CONSTRAINT "certification_actions_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certification_assessments" ADD CONSTRAINT "certification_assessments_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certification_assessments" ADD CONSTRAINT "certification_assessments_design_variant_id_variants_id_fk" FOREIGN KEY ("design_variant_id") REFERENCES "public"."variants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certification_assessments" ADD CONSTRAINT "certification_assessments_baseline_variant_id_variants_id_fk" FOREIGN KEY ("baseline_variant_id") REFERENCES "public"."variants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certification_assessments" ADD CONSTRAINT "certification_assessments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "criterion_assessments" ADD CONSTRAINT "criterion_assessments_assessment_id_certification_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."certification_assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "criterion_assessments" ADD CONSTRAINT "criterion_assessments_declared_by_users_id_fk" FOREIGN KEY ("declared_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "criterion_assessments" ADD CONSTRAINT "criterion_assessments_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assessment_evidence_assessment_idx" ON "assessment_evidence" USING btree ("assessment_id","criterion_code");--> statement-breakpoint
CREATE INDEX "assessment_history_assessment_idx" ON "assessment_history" USING btree ("assessment_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "certification_actions_uq" ON "certification_actions" USING btree ("assessment_id","action_key");--> statement-breakpoint
CREATE UNIQUE INDEX "certification_assessments_project_scheme_uq" ON "certification_assessments" USING btree ("project_id","scheme_id");--> statement-breakpoint
CREATE UNIQUE INDEX "criterion_assessments_uq" ON "criterion_assessments" USING btree ("assessment_id","criterion_code");