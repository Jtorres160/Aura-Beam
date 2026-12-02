-- Apply through the direct PostgreSQL connection before deploying.
BEGIN;
ALTER TABLE "collection_cards" ADD COLUMN "pricingRevision" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "portfolio_snapshots" ADD COLUMN "pricingBasis" TEXT NOT NULL DEFAULT 'legacy';

CREATE TABLE "collection_pricing_lots" (
  "id" TEXT PRIMARY KEY,
  "collectionCardId" TEXT NOT NULL REFERENCES "collection_cards"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "quantity" INTEGER NOT NULL CHECK ("quantity" BETWEEN 1 AND 1000000),
  "variant" TEXT NOT NULL CHECK ("variant" = '' OR "variant" ~ '^[a-z0-9][a-z0-9_-]{0,95}$'),
  "condition" TEXT CHECK ("condition" IN ('NM', 'LP', 'MP', 'HP', 'DMG')),
  "grader" TEXT CHECK ("grader" IN ('PSA', 'BGS', 'CGC')),
  "grade" TEXT,
  "certification" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "verificationEvidence" TEXT,
  CHECK (("grader" IS NULL AND "grade" IS NULL AND "certification" IS NULL)
    OR ("grader" IS NOT NULL AND "grade" IS NOT NULL AND "condition" IS NULL)),
  CHECK ("certification" IS NULL OR ("quantity" = 1 AND "certification" ~ '^[A-Za-z0-9-]{3,40}$')),
  CHECK (("verifiedAt" IS NULL AND "verificationEvidence" IS NULL) OR
    ("verifiedAt" IS NOT NULL AND "certification" IS NOT NULL AND "variant" <> '' AND
      "verificationEvidence" IS NOT NULL AND length(trim("verificationEvidence")) > 0))
);
CREATE INDEX "collection_pricing_lots_collectionCardId_idx" ON "collection_pricing_lots"("collectionCardId");
CREATE UNIQUE INDEX "collection_pricing_lots_verified_cert_idx"
  ON "collection_pricing_lots"("grader", upper("certification")) WHERE "verifiedAt" IS NOT NULL;

CREATE TABLE "pricing_products" (
  "provider" TEXT NOT NULL,
  "identity" TEXT NOT NULL,
  "productId" TEXT NOT NULL CHECK ("productId" ~ '^[0-9]{1,12}$'),
  "variant" TEXT NOT NULL CHECK ("variant" ~ '^[a-z0-9][a-z0-9_-]{0,95}$'),
  "productName" TEXT NOT NULL,
  "productSet" TEXT NOT NULL,
  "providerPrinting" TEXT NOT NULL DEFAULT '',
  "language" TEXT NOT NULL CHECK ("language" ~ '^[a-z]{2,8}$'),
  "evidence" TEXT NOT NULL CHECK (length(trim("evidence")) > 0),
  PRIMARY KEY ("provider", "identity", "variant"),
  CHECK (("provider" = 'pricecharting' AND "providerPrinting" = '') OR
    ("provider" = 'tcg-api' AND length(trim("providerPrinting")) > 0))
);
CREATE UNIQUE INDEX "pricing_products_provider_productId_providerPrinting_key"
  ON "pricing_products"("provider", "productId", "providerPrinting");

CREATE TABLE "pricing_cache" (
  "key" TEXT PRIMARY KEY,
  "identity" TEXT NOT NULL,
  "checkedAt" TIMESTAMP(3),
  "refreshAt" TIMESTAMP(3) NOT NULL,
  "lease" TEXT,
  "data" JSONB
);
CREATE INDEX "pricing_cache_identity_idx" ON "pricing_cache"("identity");
CREATE INDEX "pricing_cache_refreshAt_idx" ON "pricing_cache"("refreshAt");

CREATE TABLE "pricing_observations" (
  "cacheKey" TEXT NOT NULL,
  "identity" TEXT NOT NULL,
  "day" DATE NOT NULL,
  "observedAt" TIMESTAMP(3) NOT NULL,
  "quotes" JSONB NOT NULL,
  PRIMARY KEY ("cacheKey", "day")
);
CREATE INDEX "pricing_observations_identity_day_idx" ON "pricing_observations"("identity", "day");

CREATE TABLE "pricing_provider_budgets" (
  "provider" TEXT PRIMARY KEY,
  "day" DATE NOT NULL,
  "attempts" INTEGER NOT NULL CHECK ("attempts" > 0),
  "usedUnits" INTEGER NOT NULL CHECK ("usedUnits" >= "attempts"),
  "nextAttemptAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE "pricing_sales" (
  "source" TEXT NOT NULL,
  "saleId" TEXT NOT NULL,
  "identity" TEXT NOT NULL,
  "variant" TEXT NOT NULL CHECK ("variant" ~ '^[a-z0-9][a-z0-9_-]{0,95}$'),
  "language" TEXT NOT NULL CHECK ("language" ~ '^[a-z]{2,8}$'),
  "condition" TEXT CHECK ("condition" IN ('NM', 'LP', 'MP', 'HP', 'DMG')),
  "grader" TEXT CHECK ("grader" IN ('PSA', 'BGS', 'CGC')),
  "grade" TEXT,
  "currency" TEXT NOT NULL CHECK ("currency" ~ '^[A-Z]{3}$'),
  "amount" DECIMAL(18,4) NOT NULL CHECK ("amount" > 0),
  "soldAt" TIMESTAMP(3) NOT NULL,
  "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "evidence" TEXT NOT NULL CHECK (length(trim("evidence")) > 0),
  PRIMARY KEY ("source", "saleId"),
  CHECK (("grader" IS NULL AND "grade" IS NULL) OR
    ("grader" IS NOT NULL AND "grade" IS NOT NULL AND "condition" IS NULL))
);
CREATE INDEX "pricing_sales_identity_soldAt_idx" ON "pricing_sales"("identity", "soldAt");

-- Use the Prisma service role. PostgREST client roles receive no policies.
ALTER TABLE "collection_pricing_lots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pricing_products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pricing_cache" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pricing_observations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pricing_provider_budgets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pricing_sales" ENABLE ROW LEVEL SECURITY;
COMMIT;
