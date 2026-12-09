CREATE TABLE "application_creation_idempotency" (
	"resume_id" uuid NOT NULL,
	"idempotency_key" varchar(128) NOT NULL,
	"request_hash" varchar(64) NOT NULL,
	"application_id" uuid,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "application_creation_idempotency_resume_id_idempotency_key_pk" PRIMARY KEY("resume_id","idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "application_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"resume_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"sequence_number" integer NOT NULL,
	"application_version" integer NOT NULL,
	"event_type" varchar(32) NOT NULL,
	"from_status" varchar(32),
	"to_status" varchar(32) NOT NULL,
	"event_date" date NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"is_correction" boolean DEFAULT false NOT NULL,
	"corrects_event_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "application_events_seq_chk" CHECK ("application_events"."sequence_number" >= 1 AND "application_events"."application_version" >= 1),
	CONSTRAINT "application_events_type_chk" CHECK ("application_events"."event_type" IN ('created','stage_transition','stage_correction')),
	CONSTRAINT "application_events_status_chk" CHECK (("application_events"."from_status" IS NULL OR "application_events"."from_status" IN ('saved','applied','screening','online_assessment','interview','offer','accepted','rejected','withdrawn')) AND "application_events"."to_status" IN ('saved','applied','screening','online_assessment','interview','offer','accepted','rejected','withdrawn')),
	CONSTRAINT "application_events_correction_consistency_chk" CHECK ((("application_events"."event_type" = 'created' AND "application_events"."from_status" IS NULL AND "application_events"."is_correction" = false AND "application_events"."corrects_event_id" IS NULL) OR ("application_events"."event_type" = 'stage_transition' AND "application_events"."from_status" IS NOT NULL AND "application_events"."is_correction" = false AND "application_events"."corrects_event_id" IS NULL) OR ("application_events"."event_type" = 'stage_correction' AND "application_events"."from_status" IS NOT NULL AND "application_events"."is_correction" = true AND "application_events"."corrects_event_id" IS NOT NULL)) AND ("application_events"."corrects_event_id" IS NULL OR "application_events"."corrects_event_id" <> "application_events"."id"))
);
--> statement-breakpoint
CREATE TABLE "job_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"resume_id" uuid NOT NULL,
	"company" varchar(255) NOT NULL,
	"job_title" varchar(255) NOT NULL,
	"location" varchar(255),
	"salary_range" varchar(128),
	"job_url" varchar(2048),
	"notes" text DEFAULT '' NOT NULL,
	"status" varchar(32) NOT NULL,
	"branch_id" uuid,
	"submitted_branch_name" varchar(100),
	"commit_id" uuid,
	"jd_analysis_id" uuid,
	"jd_alignment_score_snapshot" integer,
	"jd_evaluated_snapshot_hash" varchar(64),
	"jd_analysis_algorithm_version" varchar(64),
	"jd_analyzed_at" timestamp with time zone,
	"jd_linked_at" timestamp with time zone,
	"jd_linked_context" varchar(32),
	"applied_date" date,
	"submitted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_applications_status_chk" CHECK ("job_applications"."status" IN ('saved','applied','screening','online_assessment','interview','offer','accepted','rejected','withdrawn')),
	CONSTRAINT "job_applications_version_chk" CHECK ("job_applications"."version" >= 1),
	CONSTRAINT "job_applications_jd_score_chk" CHECK ("job_applications"."jd_alignment_score_snapshot" IS NULL OR ("job_applications"."jd_alignment_score_snapshot" >= 0 AND "job_applications"."jd_alignment_score_snapshot" <= 100)),
	CONSTRAINT "job_applications_jd_context_chk" CHECK ("job_applications"."jd_linked_context" IS NULL OR "job_applications"."jd_linked_context" IN ('pre_submission','submission','retrospective')),
	CONSTRAINT "job_applications_submission_provenance_chk" CHECK (("job_applications"."submitted_at" IS NULL AND "job_applications"."status" IN ('saved','withdrawn') AND "job_applications"."applied_date" IS NULL AND "job_applications"."submitted_branch_name" IS NULL) OR ("job_applications"."submitted_at" IS NOT NULL AND "job_applications"."status" <> 'saved' AND "job_applications"."commit_id" IS NOT NULL AND "job_applications"."applied_date" IS NOT NULL)),
	CONSTRAINT "job_applications_jd_meta_consistency_chk" CHECK ((("job_applications"."jd_evaluated_snapshot_hash" IS NULL AND "job_applications"."jd_alignment_score_snapshot" IS NULL AND "job_applications"."jd_analysis_algorithm_version" IS NULL AND "job_applications"."jd_analyzed_at" IS NULL AND "job_applications"."jd_linked_at" IS NULL AND "job_applications"."jd_linked_context" IS NULL) OR ("job_applications"."jd_evaluated_snapshot_hash" IS NOT NULL AND "job_applications"."jd_analysis_algorithm_version" IS NOT NULL AND "job_applications"."jd_analyzed_at" IS NOT NULL AND "job_applications"."jd_linked_at" IS NOT NULL AND "job_applications"."jd_linked_context" IS NOT NULL)) AND ("job_applications"."jd_analysis_id" IS NULL OR "job_applications"."jd_evaluated_snapshot_hash" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "jd_analyses_resume_id_id_uidx" ON "jd_analyses" USING btree ("resume_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "job_applications_resume_id_id_uidx" ON "job_applications" USING btree ("resume_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "application_events_app_id_id_uidx" ON "application_events" USING btree ("application_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "application_events_app_seq_uidx" ON "application_events" USING btree ("application_id","sequence_number");--> statement-breakpoint
CREATE UNIQUE INDEX "application_events_unique_correction_target_uidx" ON "application_events" USING btree ("application_id","corrects_event_id") WHERE "application_events"."corrects_event_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "application_creation_idempotency_app_idx" ON "application_creation_idempotency" USING btree ("resume_id","application_id");--> statement-breakpoint
CREATE INDEX "application_events_resume_id_idx" ON "application_events" USING btree ("resume_id");--> statement-breakpoint
CREATE INDEX "job_applications_resume_status_updated_idx" ON "job_applications" USING btree ("resume_id","status","updated_at");--> statement-breakpoint
CREATE INDEX "job_applications_resume_commit_idx" ON "job_applications" USING btree ("resume_id","commit_id");--> statement-breakpoint
CREATE INDEX "job_applications_resume_submitted_idx" ON "job_applications" USING btree ("resume_id","submitted_at");--> statement-breakpoint
ALTER TABLE "application_creation_idempotency" ADD CONSTRAINT "application_creation_idempotency_resume_id_resumes_id_fk" FOREIGN KEY ("resume_id") REFERENCES "public"."resumes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_creation_idempotency" ADD CONSTRAINT "app_idempotency_same_resume_app_fk" FOREIGN KEY ("resume_id","application_id") REFERENCES "public"."job_applications"("resume_id","id") ON DELETE SET NULL ("application_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_events" ADD CONSTRAINT "application_events_same_resume_app_fk" FOREIGN KEY ("resume_id","application_id") REFERENCES "public"."job_applications"("resume_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_events" ADD CONSTRAINT "application_events_same_app_corrects_fk" FOREIGN KEY ("application_id","corrects_event_id") REFERENCES "public"."application_events"("application_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_resume_id_resumes_id_fk" FOREIGN KEY ("resume_id") REFERENCES "public"."resumes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_same_resume_branch_fk" FOREIGN KEY ("resume_id","branch_id") REFERENCES "public"."branches"("resume_id","id") ON DELETE SET NULL ("branch_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_same_resume_commit_fk" FOREIGN KEY ("resume_id","commit_id") REFERENCES "public"."commits"("resume_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_same_resume_jd_analysis_fk" FOREIGN KEY ("resume_id","jd_analysis_id") REFERENCES "public"."jd_analyses"("resume_id","id") ON DELETE SET NULL ("jd_analysis_id") ON UPDATE no action;