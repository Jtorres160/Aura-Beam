-- Additive migration. Apply to staging before deploying session-version code.
-- Pre-migration JWTs lack a version and will require a new sign-in.
BEGIN;
ALTER TABLE "users" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
COMMIT;
