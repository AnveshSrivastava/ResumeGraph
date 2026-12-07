CREATE TABLE "jd_analyses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"resume_id" uuid NOT NULL,
	"target_type" varchar(16) NOT NULL,
	"branch_id" uuid,
	"commit_id" uuid,
	"draft_base_commit_id" uuid,
	"evaluated_snapshot" jsonb,
	"evaluated_snapshot_hash" varchar(64) NOT NULL,
	"evaluated_at" timestamp with time zone NOT NULL,
	"algorithm_version" varchar(64) NOT NULL,
	"provider_name" varchar(64) NOT NULL,
	"model_id" varchar(128) NOT NULL,
	"fallback_reason" varchar(64),
	"company" varchar(255) NOT NULL,
	"job_title" varchar(255) NOT NULL,
	"raw_text" text NOT NULL,
	"requirements" jsonb NOT NULL,
	"alignment_score" integer NOT NULL,
	"score_breakdown" jsonb NOT NULL,
	"matching_breakdown" jsonb NOT NULL,
	"suggestions" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jd_analyses_target_type_chk" CHECK ("jd_analyses"."target_type" IN ('commit', 'draft')),
	CONSTRAINT "jd_analyses_score_range_chk" CHECK ("jd_analyses"."alignment_score" >= 0 AND "jd_analyses"."alignment_score" <= 100),
	CONSTRAINT "jd_analyses_provenance_chk" CHECK (("jd_analyses"."target_type" = 'commit' AND "jd_analyses"."commit_id" IS NOT NULL AND "jd_analyses"."draft_base_commit_id" IS NULL AND "jd_analyses"."evaluated_snapshot" IS NULL) OR ("jd_analyses"."target_type" = 'draft' AND "jd_analyses"."commit_id" IS NULL AND "jd_analyses"."evaluated_snapshot" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "jd_analyses" ADD CONSTRAINT "jd_analyses_resume_id_resumes_id_fk" FOREIGN KEY ("resume_id") REFERENCES "public"."resumes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jd_analyses" ADD CONSTRAINT "jd_analyses_same_resume_branch_fk" FOREIGN KEY ("resume_id","branch_id") REFERENCES "public"."branches"("resume_id","id") ON DELETE SET NULL ("branch_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jd_analyses" ADD CONSTRAINT "jd_analyses_same_resume_commit_fk" FOREIGN KEY ("resume_id","commit_id") REFERENCES "public"."commits"("resume_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jd_analyses" ADD CONSTRAINT "jd_analyses_same_resume_draft_base_fk" FOREIGN KEY ("resume_id","draft_base_commit_id") REFERENCES "public"."commits"("resume_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "jd_analyses_resume_created_idx" ON "jd_analyses" USING btree ("resume_id","created_at" DESC);--> statement-breakpoint
CREATE INDEX "jd_analyses_commit_id_idx" ON "jd_analyses" USING btree ("commit_id");