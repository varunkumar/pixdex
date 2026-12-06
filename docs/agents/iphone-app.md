# iPhone app

Read this note before you change the iPhone app, its sign-in route or its phone token.

Design: [iPhone app design](../superpowers/specs/2026-12-06-iphone-app-design.md).

Code: `ios/PixdeX/`. Build and test: [development guide](../development.md#iphone-app).

## Sign-in hand-off

`GET /app/auth` (`functions/app/auth.ts`) signs in the iPhone app (`ASWebAuthenticationSession`).

- The route is behind Access. The token comes from `Cf-Access-Jwt-Assertion` or the `CF_Authorization` cookie.
- No verified email gives 401 `text/plain`. Else `302` to `pixdex://auth?token=<jwt>`, `no-store`. The token is
  never in the body or a log.
- `/api/app/auth` is not in the proxy allowlist (tested). `/ingest/*` stays out of it too.
- Cost: one JWT check (cached JWKS), no D1 and no Worker call.
- The live check with the Google login is not done yet. Do it on a preview deploy in Safari first. If the cookie is
  not readable there, use a one-time email code.
