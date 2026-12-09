ALTER TABLE "jd_analyses" DROP CONSTRAINT "jd_analyses_score_range_chk";--> statement-breakpoint
ALTER TABLE "jd_analyses" ALTER COLUMN "alignment_score" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "jd_analyses" ADD CONSTRAINT "jd_analyses_score_range_chk" CHECK ("jd_analyses"."alignment_score" IS NULL OR ("jd_analyses"."alignment_score" >= 0 AND "jd_analyses"."alignment_score" <= 100));