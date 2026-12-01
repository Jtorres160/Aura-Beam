-- Additive Aura v1.0 migration. Apply before deploying application code.
BEGIN;
CREATE TABLE "collection_writes" (
    "userId" TEXT NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "response" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "collection_writes_pkey" PRIMARY KEY ("userId", "key")
);
COMMIT;
