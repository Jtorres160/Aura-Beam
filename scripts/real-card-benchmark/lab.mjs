import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { hashPassword } from "../../src/lib/password.ts";

async function localPort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  return port;
}

export async function createScanLab() {
  const appPort = await localPort();
  const dbPort = await localPort();
  const base = `http://127.0.0.1:${appPort}`;
  const dbUrl = `postgresql://postgres:fixture-only@127.0.0.1:${dbPort}/postgres?sslmode=disable&connection_limit=2`;
  const secret = randomBytes(32).toString("hex");
  const env = {
    ...process.env, DATABASE_URL: dbUrl, DIRECT_URL: dbUrl,
    AUTH_URL: base, NEXTAUTH_URL: base, AUTH_SECRET: secret, NEXTAUTH_SECRET: secret,
    GOOGLE_CLIENT_ID: "fixture-only", GOOGLE_CLIENT_SECRET: "fixture-only",
    DEV_AUTH_BYPASS: "false", DEV_AUTH_BYPASS_ALLOW_REMOTE_DB: "false",
    SENTRY_DSN: "", NEXT_PUBLIC_SENTRY_DSN: "", SENTRY_AUTH_TOKEN: "",
    NEXT_TELEMETRY_DISABLED: "1", PROVIDER_RETRY_BASE_MS: "200",
    CATALOG_LOCAL_ENABLED: "0", FINGERPRINT_SHADOW_ENABLED: "0",
    RECOGNITION_MEMORY_SERVE: "0", RECOGNITION_MEMORY_SHADOW: "0",
  };
  const db = new PGlite();
  const socket = new PGLiteSocketServer({ host: "127.0.0.1", port: dbPort, db, maxConnections: 8 });
  let app;
  let log = "";
  const close = async () => {
    if (app && app.exitCode === null) {
      const stopped = new Promise((resolve) => app.once("exit", resolve));
      app.kill();
      await Promise.race([stopped, delay(1500, undefined, { ref: false })]);
    }
    await socket.stop().catch(() => {});
    await db.close();
  };
  try {
    const sql = execFileSync(process.execPath, [
      "node_modules/prisma/build/index.js", "migrate", "diff", "--from-empty",
      "--to-schema-datamodel", "prisma/schema.prisma", "--script",
    ], { env, encoding: "utf8", windowsHide: true });
    // The real route runs with the optional fingerprint extension switched off.
    await db.exec(sql.replace(/vector\(512\)/g, "TEXT"));
    await socket.start();
    app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(appPort)], {
      env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    });
    for (const stream of [app.stdout, app.stderr]) stream.setEncoding("utf8").on("data", (data) => { log = (log + data).slice(-3500); });
    const request = (path, init = {}) => fetch(base + path, { redirect: "manual", ...init });
    let ready = false;
    for (let i = 0; i < 80 && app.exitCode === null; i++) {
      if (await request("/login").then((res) => res.ok).catch(() => false)) { ready = true; break; }
      await delay(200);
    }
    if (!ready) throw new Error(`Local production scanner did not start. Build Aura first.\n${log}`);

    let collector = 0;
    async function newSession() {
      const id = `benchmark-${++collector}`;
      const email = `${id}@example.test`;
      const password = randomBytes(24).toString("hex");
      await db.query('INSERT INTO users(id, email, "emailVerified", "passwordHash", "updatedAt") VALUES ($1, $2, now(), $3, now())',
        [id, email, hashPassword(password)]);
      const challenge = await request("/api/auth/csrf");
      const { csrfToken } = await challenge.json();
      const cookie = challenge.headers.getSetCookie().map((x) => x.split(";")[0]).join("; ");
      const login = await request("/api/auth/callback/credentials", {
        method: "POST", headers: { Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded",
          "X-Auth-Return-Redirect": "1", Origin: base },
        body: new URLSearchParams({ email, password, csrfToken, callbackUrl: base + "/scanner" }),
      });
      const sessionCookie = login.headers.getSetCookie().map((x) => x.split(";")[0])
        .filter((x) => x.includes("session-token") && !x.endsWith("=")).join("; ");
      if (!sessionCookie) throw new Error("Isolated scanner sign-in failed.");
      let lastHistoryId;
      return {
        async scan(image, stripTop) {
          const started = performance.now();
          const response = await request("/api/scanner/scan", {
            method: "POST", headers: { "Content-Type": "application/json", Cookie: sessionCookie },
            body: JSON.stringify({ image, stripTop }), signal: AbortSignal.timeout(110_000),
          });
          const body = await response.json().catch(() => ({}));
          const elapsed = Math.round(performance.now() - started);
          if (response.status === 429 && body.stage === "rate-limit") {
            return { retrySeconds: Number(response.headers.get("retry-after")) || 10 };
          }
          const data = await db.query(`
            SELECT s.id, s."ocrText", s."processingTime", c."externalId", c."setCode", c."collectorNumber"
            FROM "scan_history" s LEFT JOIN cards c ON c.id = s."cardId"
            WHERE s."userId" = $1 ORDER BY s."createdAt" DESC LIMIT 1
          `, [id]);
          const row = data.rows[0]?.id !== lastHistoryId ? data.rows[0] : undefined;
          lastHistoryId = data.rows[0]?.id;
          return { body, httpStatus: response.status, elapsed, row };
        },
      };
    }
    return { newSession, close };
  } catch (error) {
    await close();
    throw error;
  }
}
