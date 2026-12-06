CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(255) NOT NULL,
	"full_name" varchar(255) NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id_hash" varchar(64) PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"csrf_token" varchar(128) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "branches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"resume_id" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"display_name" varchar(255) NOT NULL,
	"color" varchar(32) DEFAULT '#121212' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"head_commit_id" uuid,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commit_parents" (
	"commit_id" uuid NOT NULL,
	"parent_commit_id" uuid NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "commit_parents_commit_id_parent_commit_id_pk" PRIMARY KEY("commit_id","parent_commit_id"),
	CONSTRAINT "commit_parents_no_self_parent" CHECK ("commit_parents"."commit_id" <> "commit_parents"."parent_commit_id"),
	CONSTRAINT "commit_parents_valid_position" CHECK ("commit_parents"."position" >= 0 AND "commit_parents"."position" <= 1)
);
--> statement-breakpoint
CREATE TABLE "commits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"resume_id" uuid NOT NULL,
	"branch_id" uuid,
	"message" text NOT NULL,
	"category" varchar(32) DEFAULT 'initial' NOT NULL,
	"schema_version" integer DEFAULT 2 NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "resumes" ADD COLUMN "user_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "resumes" ADD COLUMN "default_branch_id" uuid;--> statement-breakpoint
ALTER TABLE "resumes" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branches" ADD CONSTRAINT "branches_resume_id_resumes_id_fk" FOREIGN KEY ("resume_id") REFERENCES "public"."resumes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branches" ADD CONSTRAINT "branches_head_commit_id_commits_id_fk" FOREIGN KEY ("head_commit_id") REFERENCES "public"."commits"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commit_parents" ADD CONSTRAINT "commit_parents_commit_id_commits_id_fk" FOREIGN KEY ("commit_id") REFERENCES "public"."commits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commit_parents" ADD CONSTRAINT "commit_parents_parent_commit_id_commits_id_fk" FOREIGN KEY ("parent_commit_id") REFERENCES "public"."commits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commits" ADD CONSTRAINT "commits_resume_id_resumes_id_fk" FOREIGN KEY ("resume_id") REFERENCES "public"."resumes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commits" ADD CONSTRAINT "commits_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_at_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "branches_resume_id_name_uidx" ON "branches" USING btree ("resume_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "branches_one_default_per_resume_uidx" ON "branches" USING btree ("resume_id") WHERE "branches"."is_default" = true;--> statement-breakpoint
CREATE INDEX "branches_resume_id_idx" ON "branches" USING btree ("resume_id");--> statement-breakpoint
CREATE UNIQUE INDEX "commit_parents_commit_position_uidx" ON "commit_parents" USING btree ("commit_id","position");--> statement-breakpoint
CREATE INDEX "commit_parents_parent_commit_id_idx" ON "commit_parents" USING btree ("parent_commit_id");--> statement-breakpoint
CREATE INDEX "commits_resume_id_created_at_idx" ON "commits" USING btree ("resume_id","created_at");--> statement-breakpoint
CREATE INDEX "commits_branch_id_idx" ON "commits" USING btree ("branch_id");--> statement-breakpoint
ALTER TABLE "resumes" ADD CONSTRAINT "resumes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "resumes_user_id_deleted_at_idx" ON "resumes" USING btree ("user_id","deleted_at");--> statement-breakpoint
ALTER TABLE "resumes" DROP COLUMN "schema_version";--> statement-breakpoint
ALTER TABLE "resumes" DROP COLUMN "data";