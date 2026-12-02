// Prepare only the disposable PGlite database bound to loopback port 38424.
// The vector column is changed to text in this generated schema because
// PGlite's bundled PostgreSQL has no pgvector. Recognition fingerprint flags
// remain off. This is not a staging or production migration procedure.
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const port = Number(process.env.AURA_FIXTURE_DB_PORT ?? 38424);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535);
const url = `postgresql://postgres:fixture-only@127.0.0.1:${port}/postgres?sslmode=disable&connection_limit=1&pgbouncer=true`;
const schema = await readFile(new URL("../prisma/schema.prisma", import.meta.url), "utf8");
assert.match(schema, /Unsupported\("vector\(512\)"\)\?/);
await mkdir(resolve("tmp"), { recursive: true });
const fixtureSchema = resolve("tmp/local-fixture-schema.prisma");
await writeFile(fixtureSchema, schema.replace('Unsupported("vector(512)")?', "String?"));
const result = spawnSync(process.execPath, [resolve("node_modules/prisma/build/index.js"), "db", "push", "--skip-generate",
  "--accept-data-loss", "--schema", fixtureSchema], {
  cwd: resolve("."), stdio: "inherit", env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
console.log("Disposable local fixture schema is ready. Never use this command on staging or production.");
