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

## Ingest client

`ios/PixdeX/Sources/Ingest/IngestClient.swift` calls the seven routes that the phone token may use. These are
`check-hashes`, `photo`, `thumbnail/:hash`, `faces`, `species`, `places` and `rating`.

- The token comes from `Keychain.token()` on each call. A missing token gives `IngestError.unauthorized` and no request.
- A 401 gives `unauthorized` and the client does not retry. A 413 gives `payloadTooLarge`.
  Other errors give `server(n)`.
- Limits (same as the Worker): 100 hashes per check, 100 photos per species or places request, 10 faces per photo
  (the first 10 given), thumbnail at most 2 MiB (refused before any request).
- `faces` takes `contentHash`, not a photo id. This is the key that the Worker uses.
- Fixtures: `ios/PixdeX/Tests/Fixtures/*.json`. The Swift tests encode the payloads and compare them with the files.
  `worker/test/ios-fixtures.test.ts` parses the same files with the Worker schemas. Change both sides together.
- Cost: about 5 requests for each new photo. The client adds no Worker CPU or D1 use beyond these routes.
