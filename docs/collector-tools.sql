-- Additive Postgres upgrade for existing Aura installations.
BEGIN;
ALTER TABLE "decks" ADD COLUMN IF NOT EXISTS "cards" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "folders" ADD COLUMN IF NOT EXISTS "entryIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
COMMIT;
