DO $$
DECLARE
  v_bad_default_branches integer;
  v_bad_branch_heads integer;
  v_bad_commit_branches integer;
  v_bad_commit_parents integer;
BEGIN
  SELECT COUNT(*) INTO v_bad_default_branches
  FROM "resumes" r
  LEFT JOIN "branches" b ON b."id" = r."default_branch_id"
  WHERE r."default_branch_id" IS NOT NULL
    AND (b."id" IS NULL OR b."resume_id" <> r."id");

  IF v_bad_default_branches > 0 THEN
    RAISE EXCEPTION 'Migration aborted: % resume(s) have default_branch_id pointing to a missing or cross-resume branch', v_bad_default_branches;
  END IF;

  SELECT COUNT(*) INTO v_bad_branch_heads
  FROM "branches" b
  LEFT JOIN "commits" c ON c."id" = b."head_commit_id"
  WHERE b."head_commit_id" IS NOT NULL
    AND (c."id" IS NULL OR c."resume_id" <> b."resume_id");

  IF v_bad_branch_heads > 0 THEN
    RAISE EXCEPTION 'Migration aborted: % branch(es) have head_commit_id pointing to a missing or cross-resume commit', v_bad_branch_heads;
  END IF;

  SELECT COUNT(*) INTO v_bad_commit_branches
  FROM "commits" c
  LEFT JOIN "branches" b ON b."id" = c."branch_id"
  WHERE c."branch_id" IS NOT NULL
    AND (b."id" IS NULL OR b."resume_id" <> c."resume_id");

  IF v_bad_commit_branches > 0 THEN
    RAISE EXCEPTION 'Migration aborted: % commit(s) have branch_id pointing to a missing or cross-resume branch', v_bad_commit_branches;
  END IF;

  SELECT COUNT(*) INTO v_bad_commit_parents
  FROM "commit_parents" cp
  JOIN "commits" c ON c."id" = cp."commit_id"
  JOIN "commits" p ON p."id" = cp."parent_commit_id"
  WHERE c."resume_id" <> p."resume_id";

  IF v_bad_commit_parents > 0 THEN
    RAISE EXCEPTION 'Migration aborted: % commit_parents row(s) link commits across different resumes', v_bad_commit_parents;
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "branches" DROP CONSTRAINT "branches_head_commit_id_commits_id_fk";
--> statement-breakpoint
ALTER TABLE "commit_parents" DROP CONSTRAINT "commit_parents_commit_id_commits_id_fk";
--> statement-breakpoint
ALTER TABLE "commit_parents" DROP CONSTRAINT "commit_parents_parent_commit_id_commits_id_fk";
--> statement-breakpoint
ALTER TABLE "commits" DROP CONSTRAINT "commits_branch_id_branches_id_fk";
--> statement-breakpoint
CREATE UNIQUE INDEX "branches_resume_id_id_uidx" ON "branches" USING btree ("resume_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "commits_resume_id_id_uidx" ON "commits" USING btree ("resume_id","id");
--> statement-breakpoint
ALTER TABLE "commit_parents" ADD COLUMN "resume_id" uuid;
--> statement-breakpoint
UPDATE "commit_parents" cp
SET "resume_id" = c."resume_id"
FROM "commits" c
WHERE c."id" = cp."commit_id";
--> statement-breakpoint
ALTER TABLE "commit_parents" ALTER COLUMN "resume_id" SET NOT NULL;
--> statement-breakpoint
CREATE INDEX "commit_parents_resume_id_idx" ON "commit_parents" USING btree ("resume_id");
--> statement-breakpoint
ALTER TABLE "commit_parents" ADD CONSTRAINT "commit_parents_same_resume_commit_fk" FOREIGN KEY ("resume_id","commit_id") REFERENCES "public"."commits"("resume_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "commit_parents" ADD CONSTRAINT "commit_parents_same_resume_parent_fk" FOREIGN KEY ("resume_id","parent_commit_id") REFERENCES "public"."commits"("resume_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "resumes" ADD CONSTRAINT "resumes_same_resume_default_branch_fk" FOREIGN KEY ("id","default_branch_id") REFERENCES "public"."branches"("resume_id","id") ON DELETE SET NULL ("default_branch_id") ON UPDATE no action DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
ALTER TABLE "branches" ADD CONSTRAINT "branches_same_resume_head_commit_fk" FOREIGN KEY ("resume_id","head_commit_id") REFERENCES "public"."commits"("resume_id","id") ON DELETE SET NULL ("head_commit_id") ON UPDATE no action DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
ALTER TABLE "commits" ADD CONSTRAINT "commits_same_resume_branch_fk" FOREIGN KEY ("resume_id","branch_id") REFERENCES "public"."branches"("resume_id","id") ON DELETE SET NULL ("branch_id") ON UPDATE no action DEFERRABLE INITIALLY DEFERRED;
