import type { JWT } from "next-auth/jwt";

type AccountState = { sessionVersion: number; role: string } | null;

/** Auth.js calls its JWT callback for sign-in and every session read. A failed
 * lookup, missing account, or old cookie is never an authenticated session. */
export async function checkedSessionToken(
  token: JWT,
  signingInUserId: string | undefined,
  readAccount: (id: string) => Promise<AccountState>,
): Promise<JWT | null> {
  const userId = signingInUserId ?? (typeof token.id === "string" ? token.id : undefined);
  if (!userId) return null;

  try {
    const account = await readAccount(userId);
    if (!account || !Number.isSafeInteger(account.sessionVersion) || account.sessionVersion < 0) return null;
    // Cookies minted before this migration have no version and require sign-in.
    if (!signingInUserId && token.sessionVersion !== account.sessionVersion) return null;
    return { ...token, id: userId, role: account.role, sessionVersion: account.sessionVersion };
  } catch {
    // An unavailable revocation store must not turn into a valid session.
    return null;
  }
}
