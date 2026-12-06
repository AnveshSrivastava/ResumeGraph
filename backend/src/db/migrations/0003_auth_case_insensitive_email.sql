DO $$
DECLARE
  v_duplicate_emails integer;
BEGIN
  SELECT COUNT(*) INTO v_duplicate_emails
  FROM (
    SELECT lower("email")
    FROM "users"
    GROUP BY lower("email")
    HAVING COUNT(*) > 1
  ) dupes;

  IF v_duplicate_emails > 0 THEN
    RAISE EXCEPTION 'Migration aborted: % case-insensitive duplicate email group(s) found in users table', v_duplicate_emails;
  END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_lower_uidx" ON "users" USING btree (lower("email"));
