import assert from "node:assert/strict";
import test from "node:test";
import { releaseConfigProblems } from "@/lib/release/config-preflight";

const safe = {
  NEXTAUTH_URL: "https://staging.example.org", NEXT_PUBLIC_APP_URL: "https://staging.example.org",
  DATABASE_URL: "postgresql://user:secret@pool.example.org/aura",
  DIRECT_URL: "postgresql://user:secret@direct.example.org/aura",
  NEXTAUTH_SECRET: "x".repeat(32), CRON_SECRET: "y".repeat(32), OPENAI_API_KEY: "key-value",
  GOOGLE_CLIENT_ID: "google-id", GOOGLE_CLIENT_SECRET: "google-secret", SENTRY_DSN: "https://example.org/1",
};

test("staging preflight accepts a declared remote target without leaking secrets", () => {
  assert.deepEqual(releaseConfigProblems(safe, "https://staging.example.org"), []);
});

test("staging preflight rejects remote bypass, fixture and experimental flags", () => {
  const problems = releaseConfigProblems({ ...safe, DEV_AUTH_BYPASS: "true", DEV_AUTH_BYPASS_ALLOW_REMOTE_DB: "true",
    NEXT_PUBLIC_AURA_LOCAL_FIXTURES: "1", FINGERPRINT_SHADOW_ENABLED: "1" }, "https://staging.example.org");
  assert.ok(problems.some((problem) => problem.includes("DEV_AUTH_BYPASS must")));
  assert.ok(problems.some((problem) => problem.includes("NEXT_PUBLIC_AURA_LOCAL_FIXTURES")));
  assert.equal(problems.join(" ").includes("key-value"), false);
});

test("staging preflight rejects mismatched and local destinations", () => {
  assert.ok(releaseConfigProblems(safe, "http://localhost:3000").length > 0);
  const problems = releaseConfigProblems({ ...safe, DIRECT_URL: "postgresql://localhost/aura",
    NEXTAUTH_URL: "http://localhost:3000" }, "https://staging.example.org");
  assert.ok(problems.some((problem) => problem.includes("DIRECT_URL")));
  assert.ok(problems.some((problem) => problem.includes("NEXTAUTH_URL")));
});
