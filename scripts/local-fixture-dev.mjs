// Start the collector app with a local-only bypass and exact-image fixtures.
import { spawn } from "node:child_process";
import { resolve } from "node:path";

const port = Number(process.env.AURA_FIXTURE_DB_PORT ?? 38424);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid local fixture DB port.");
const appPort = Number(process.env.AURA_FIXTURE_APP_PORT ?? 3000);
if (!Number.isInteger(appPort) || appPort < 1024 || appPort > 65535) throw new Error("Invalid local app port.");
const url = `postgresql://postgres:fixture-only@127.0.0.1:${port}/postgres?sslmode=disable&connection_limit=1&pgbouncer=true`;
const appUrl = `http://localhost:${appPort}`;
const child = spawn(process.execPath, [resolve("node_modules/next/dist/bin/next"), "dev", "--webpack", "--port", String(appPort)], {
  cwd: resolve("."), stdio: "inherit", env: {
    ...process.env,
    DATABASE_URL: url, DIRECT_URL: url,
    DEV_AUTH_BYPASS: "true", NEXT_PUBLIC_AURA_LOCAL_FIXTURES: "1",
    NEXTAUTH_URL: appUrl, AUTH_URL: appUrl, NEXT_PUBLIC_APP_URL: appUrl,
    NEXTAUTH_SECRET: "aura-disposable-local-fixture-secret", AUTH_SECRET: "aura-disposable-local-fixture-secret",
    OPENAI_API_KEY: "", SENTRY_DSN: "", NEXT_PUBLIC_SENTRY_DSN: "",
    NEXT_PUBLIC_SCANNER_RECTIFY: "0", RECOGNITION_MEMORY_SERVE: "0",
  },
});
child.on("error", (error) => { console.error(error); process.exitCode = 1; });
child.on("exit", (code) => { process.exitCode = code ?? 1; });
