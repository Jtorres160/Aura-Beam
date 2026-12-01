# Session revocation implementation and release evidence

**Release status: NO-GO.** This change has local tests only. It does not close staging, device, or accuracy gates.

## Behavior and rollout

`users.sessionVersion` is an additive integer with default 0. Apply [session-revocation.sql](./session-revocation.sql) to a verified staging database **before** deploying code that selects the column. Back up and restore staging first, then test the migration and old-session behavior. Do not apply it to production as part of this work.

On sign-in, the Auth.js JWT callback reads the account's current version and embeds it in the cookie. On every subsequent session read, it reads the live account again. A missing account, old or missing version, or failed database lookup returns no session; Auth.js clears the cookie. This also refreshes the role from the database. Pre-migration cookies have no version and require a new sign-in after rollout.

Settings → **Sign out all devices** calls `POST /api/account/sessions/revoke`. The endpoint requires a same-origin request and a current session, then atomically increments the account version. The current and other previously issued cookies fail their next session check. Account deletion removes the user row, so its old cookies also fail. Ordinary sign-out still ends only the current browser session. The development-only auth bypass is unchanged; the revoke endpoint returns 409 while that bypass is active, because its synthetic session cannot be globally revoked.

The old `session.accessToken` was removed: no code in this repository consumes or verifies that separately signed 30-day bearer token. If an external consumer exists, it needs its own revocation check before relying on old tokens; no such consumer is evidenced in this repo.

## Coverage and exceptions

Every protected API route and the admin server layout call the shared `auth()` getter. `src/proxy.ts` wraps page requests with Auth.js and uses its checked `req.auth`; the `/api/auth/session` handler also uses the Auth.js callback. Thus each of those paths uses the live version check. The development bypass deliberately skips it only when its three local-development gates are enabled. Cron routes use `CRON_SECRET` instead of user sessions. Public catalog, contact, registration, and authentication callback routes do not require a user session. Client `useSession()` state is display-only; protected data and writes are gated server-side.

## Staging evidence required

Owner: release/security engineer and backend QA. Record the staging build SHA, database snapshot/restore proof, migration command and schema inspection, and all request/response IDs in the release run sheet. Verify: (1) fresh credentials and Google sessions work, (2) a cookie from before migration requires sign-in, (3) two independent browsers become unauthorized after one uses Sign out all devices, (4) a deleted account's old cookie cannot access dashboard, collection, scanner, pricing, or admin routes, (5) a demoted admin loses admin access, and (6) a simulated database lookup failure fails closed. Test proxy page redirects and API 401 responses separately. Measure added auth lookup latency and database load. Keep public release NO-GO until this and the other P0/P1 gates have evidence and owners.
