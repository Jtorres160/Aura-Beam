import { readFile } from "node:fs/promises";
import { Prisma, PrismaClient } from "@prisma/client";
import { gradeFor, isCondition, isCurrency, isGrader, priceIdentity } from "@/lib/pricing/model";
import { object, sourceDate } from "@/lib/pricing/providers";

const [kind, filename, option] = process.argv.slice(2);
if (!filename || (kind !== "products" && kind !== "sales") || (option && option !== "--apply")) {
  throw new Error("Usage: node --import ./test/register.mjs scripts/pricing-import.ts products|sales <reviewed.json> [--apply]");
}

const rows: unknown = JSON.parse(await readFile(filename, "utf8"));
if (!Array.isArray(rows) || !rows.length || rows.length > 5_000) throw new Error("Expected between 1 and 5,000 reviewed rows.");

function field(value: unknown, label: string, pattern: RegExp) {
  if (typeof value !== "string" || !pattern.test(value)) throw new Error(`Invalid ${label}`);
  return value;
}

function review(value: unknown) {
  const row = object(value);
  if (!row) throw new Error("Expected an object");
  const identity = typeof row.identity === "string" ? row.identity : "";
  const separator = identity.indexOf(":");
  if (priceIdentity(identity.slice(0, separator), identity.slice(separator + 1))?.key !== identity) throw new Error("Invalid canonical identity");
  return {
    row,
    identity,
    variant: field(row.variant, "variant", /^[a-z0-9][a-z0-9_-]{0,95}$/),
    language: field(row.language, "language", /^[a-z]{2,8}$/),
    evidence: field(row.evidence, "review evidence", /^\S.{7,499}$/),
  };
}

function product(value: unknown): Prisma.PricingProductCreateManyInput {
  const { row, ...match } = review(value);
  const provider = field(row.provider, "provider", /^(pricecharting|tcg-api)$/);
  return {
    ...match, provider,
    productId: field(row.productId, "product ID", /^\d{1,12}$/),
    productName: field(row.productName, "product name", /^\S.{0,199}$/),
    productSet: field(row.productSet, "product set", /^\S.{0,199}$/),
    providerPrinting: provider === "tcg-api" ? field(row.providerPrinting, "provider printing", /^\S.{0,99}$/) : "",
  };
}

const allowed = new Set((process.env.PRICING_SALES_SOURCES ?? "").split(",").map((source) => source.trim()).filter(Boolean));

function sale(value: unknown): Prisma.PricingSaleCreateManyInput {
  const { row, ...match } = review(value);
  const source = field(row.source, "source", /^\S.{0,79}$/);
  if (!allowed.has(source)) throw new Error("Source is absent from PRICING_SALES_SOURCES");
  if (row.status !== "completed") throw new Error("Sale requires completed status");
  const soldAt = sourceDate(row.soldAt);
  if (!soldAt || !isCurrency(row.currency)) throw new Error("Invalid sold date or currency");
  const amount = field(row.amount, "sale amount", /^\d{1,14}(\.\d{1,4})?$/);
  if (Number(amount) <= 0) throw new Error("Sale amount must be positive");
  const condition = isCondition(row.condition) ? row.condition : null;
  const grader = isGrader(row.grader) ? row.grader : null;
  const grade = grader ? gradeFor(grader, row.grade) : null;
  if ((row.grader != null && !grader) || (row.grade != null && !grade) || (row.condition != null && !condition) ||
    (grader && (!grade || condition))) throw new Error("Invalid condition or grade");
  return { ...match, source, saleId: field(row.saleId, "sale ID", /^\S.{0,199}$/), soldAt,
    amount, currency: row.currency, condition, grader, grade };
}

const db = option === "--apply" ? new PrismaClient() : null;
try {
  if (kind === "products") {
    const entries = rows.map(product);
    if (new Set(entries.map(({ provider, identity, variant }) => JSON.stringify([provider, identity, variant]))).size !== entries.length ||
      new Set(entries.map(({ provider, productId, providerPrinting }) => JSON.stringify([provider, productId, providerPrinting]))).size !== entries.length) {
      throw new Error("Duplicate product or printing association in this import");
    }
    if (db) await db.$transaction(entries.map((entry) => db.pricingProduct.upsert({
      where: { provider_identity_variant: { provider: entry.provider, identity: entry.identity, variant: entry.variant } },
      create: entry, update: entry,
    })));
    console.log(`${db ? "Saved" : "Validated"} ${entries.length} reviewed product mappings.`);
  } else {
    const entries = rows.map(sale);
    if (new Set(entries.map(({ source, saleId }) => JSON.stringify([source, saleId]))).size !== entries.length) {
      throw new Error("Duplicate sale IDs in this import");
    }
    const result = db ? await db.pricingSale.createMany({ data: entries, skipDuplicates: true }) : null;
    console.log(result ? `Saved ${result.count} reviewed sales. ${entries.length - result.count} already existed.` :
      `Validated ${entries.length} reviewed sales.`);
  }
} finally {
  await db?.$disconnect();
}
