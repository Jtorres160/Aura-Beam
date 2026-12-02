const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "postgres", "db", "host.docker.internal"]);
const FORBIDDEN_FLAGS = [
  "DEV_AUTH_BYPASS", "DEV_AUTH_BYPASS_ALLOW_REMOTE_DB", "NEXT_PUBLIC_AURA_LOCAL_FIXTURES",
  "NEXT_PUBLIC_SCANNER_RECTIFY", "FINGERPRINT_SHADOW_ENABLED", "RECOGNITION_MEMORY_SERVE",
] as const;

function parsedUrl(value: string | undefined): URL | null {
  try { return value ? new URL(value) : null; } catch { return null; }
}

/** Read-only configuration gate. It checks shape and target, not credential validity. */
export function releaseConfigProblems(env: Record<string, string | undefined>, expectedOrigin: string): string[] {
  const problems: string[] = [];
  const expected = parsedUrl(expectedOrigin);
  if (!expected || expected.protocol !== "https:" || expected.pathname !== "/" ||
      expected.search || expected.hash || LOCAL_HOSTS.has(expected.hostname)) {
    return ["A non-local HTTPS expected origin is required."];
  }

  for (const key of ["NEXTAUTH_URL", "NEXT_PUBLIC_APP_URL"] as const) {
    const url = parsedUrl(env[key]);
    if (!url || url.origin !== expected.origin) problems.push(`${key} must match the expected HTTPS origin.`);
  }
  if (env.AUTH_URL && parsedUrl(env.AUTH_URL)?.origin !== expected.origin) {
    problems.push("AUTH_URL must match the expected HTTPS origin when set.");
  }
  for (const key of ["DATABASE_URL", "DIRECT_URL"] as const) {
    const url = parsedUrl(env[key]);
    if (!url || !["postgresql:", "postgres:"].includes(url.protocol) || LOCAL_HOSTS.has(url.hostname)) {
      problems.push(`${key} must point to a non-local PostgreSQL target.`);
    }
  }
  for (const key of ["NEXTAUTH_SECRET", "CRON_SECRET", "OPENAI_API_KEY", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"] as const) {
    const value = env[key]?.trim();
    if (!value || /^(your-|placeholder|changeme)/i.test(value)) problems.push(`${key} must be configured.`);
  }
  if ((env.NEXTAUTH_SECRET?.length ?? 0) < 32) problems.push("NEXTAUTH_SECRET must have at least 32 characters.");
  if ((env.CRON_SECRET?.length ?? 0) < 32) problems.push("CRON_SECRET must have at least 32 characters.");
  if (!env.SENTRY_DSN && !env.NEXT_PUBLIC_SENTRY_DSN) problems.push("A Sentry DSN is required for staging monitoring.");
  for (const key of FORBIDDEN_FLAGS) {
    if (env[key] === "true" || env[key] === "1") problems.push(`${key} must be disabled for staging.`);
  }
  return problems;
}
