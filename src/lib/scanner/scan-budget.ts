import { prisma } from "@/lib/prisma";
import { SCAN_DAILY_LIMIT, startOfUtcDay } from "@/lib/rate-limit";

/** Reserve a paid attempt before any model call. PostgreSQL rechecks the
 * predicate after acquiring the row, so parallel instances share the limit. */
export async function reserveScanAttempt(userId: string, now = new Date(), db = prisma) {
  const day = startOfUtcDay(now);
  const updated = await db.$queryRaw<{ id: string }[]>`
    UPDATE "users"
    SET "scansToday" = CASE WHEN "scansResetAt" < ${day} THEN 1 ELSE "scansToday" + 1 END,
        "scansResetAt" = ${day}
    WHERE "id" = ${userId} AND ("scansResetAt" < ${day} OR "scansToday" < ${SCAN_DAILY_LIMIT})
    RETURNING "id"
  `;
  if (updated.length > 0) return "reserved";
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
  return user ? "limited" : "missing";
}
