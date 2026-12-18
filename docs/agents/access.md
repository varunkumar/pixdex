# Access, sharing, write authorization and Pages Functions

Read this note before you change the access model, sharing, roles, write authorization, invites or `functions/`.

A favourite never gives access to a photo. See [favourites](favourites.md).

## Parts

| Area | Files |
|---|---|
| Roles and read scope | `worker/src/access.ts`, `worker/src/db/visibility.ts` |
| Admin | `worker/src/admin.ts`, `worker/src/cf/accessApi.ts` |
| Proxy | `functions/api/[[path]].ts` |
| Access JWT, Turnstile | `functions/_lib/access.ts`, `functions/_lib/turnstile.ts` |
| Public enroll | `functions/enroll.ts`, `functions/api/enroll.ts` |
| UI | `useMe.ts`, `ShareAlbumModal.tsx`, `AdminAccess.tsx` (`/admin/access`), `UserAvatar.tsx`, `avatarUtils.ts` |

## Rules

- The Cloudflare Access group `pixdex-approved` is the only login gate. Sharing an album does not give login.
- There is no application allowlist check (one D1 read for each call). There is no default owner or special user.
- Store emails in lowercase and compare them exactly. Do not wrap them in `lower()`.
- Migration 0016 triggers stop any other write. `shared_with` is valid JSON or NULL.
- Scope every read to the viewer (`scopeFor`, `photoAccess`, `canEditFor`). There is no unscoped fast path.
- An invisible resource is 404. A write by a viewer is 403. A journey is visible to its creator only.
- Each non-ingest write authorizes itself in its handler (`albumRole`, `faceRoles`, `personRole`).
- Register each such write with `guardedWrite` (`guardedWrites` in `worker/src/index.ts`). A test fails if not.
- `POST /enroll` is the only exception. It authorizes by token.
- The Worker never reads `OWNER_EMAIL`. `ADMIN_EMAIL` is a separate setting.
- `CF_API_TOKEN` is a Worker secret only. It can add anyone to the group.

## Behaviour

### Identity

1. Access protects the Pages site and adds a signed JWT (`Cf-Access-Jwt-Assertion`).
2. The proxy verifies it: RS256 signature against the team JWKS, `aud` equals `ACCESS_AUD`, `exp` and `nbf`.
3. The proxy sends the verified, lowercase email as `X-Viewer-Email`. It drops any client value.
4. The Worker needs `READ_TOKEN` and `X-Viewer-Email` on each read and write, else 401.

- The JWKS is cached in each isolate for 1 hour.
- CSP `sandbox` on reads blocks SVG scripts.
- No valid JWT gives 401. Without `ACCESS_TEAM_DOMAIN` or `ACCESS_AUD`, each `/api` call gives 500.

### Roles

- `albums.owner_email` is the owner. `albums.shared_with` is a JSON array of emails, or NULL.
- A role is owner, viewer or none. A user sees their own albums and the albums shared with them.
- An album with a NULL owner, and a photo with no album, is invisible to all until `npm run backfill-owner`.
- `POST /ingest/photo` requires `ownerEmail`. The first photo stamps an unowned album (one more row write).
- It returns 409 for an album that another user owns.
- A viewer gets `path` and `driveFileId` as null.
- `GET /albums` gives a viewer `ownerEmail`, not the other viewers. The owner gets `sharedWith`.
- A thumbnail request is one D1 read: `content_hash` lookup joined to the album.

| Route | Behaviour |
|---|---|
| `GET /me` | `{ email, admin }`. No D1. `useMe()` caches it for ever |
| `PUT /albums/shares` | Owner only. Replaces the list, 50 emails at most |
| `GET /access/photo/:id` | 204 or 404. The proxy calls it for each original, for the owner also |

### Frontend gates

| Control | Condition |
|---|---|
| Photo review and face naming on a photo | `photo.canEdit` (user owns the album) |
| Album cover, Reposition, Share | album `role === 'owner'` (from `album-summary`) |
| Rename, delete, match, cover of a person | person `canEdit` (user created the person) |
| Access page and nav link | `admin` |

Person ownership and private names are in [people](people.md).
Phone sign-in: [note](iphone-app.md).

### Proxy allowlists

Only these routes go through. `/ingest/*` is never reachable. `GET access/photo/:id` is not open to the browser.

| Method | Routes |
|---|---|
| GET | `search`, `timeline`, `timeline/buckets`, `albums`, `albums/contents`, `daily-pick`, `insights/:name`, `me` |
| GET | `photos/:id`, `photos/:id/faces`, `thumbnails/:hash`, `faces/:id/crop`, `originals/:id` (through the tunnel) |
| GET | `people`, `people/groups`, `people/ignored`, `people/review-queue`, `people/known`, `people/mosaic` |
| GET | `people/galaxy`, `people/together`, `people/:id/faces`, `people/:id/auto-faces`, `albums/carousel`, `species`, `species/*` |
| GET | `admin/requests`, `journeys`, `journeys/:id` (also `journeys/photos`) |
| PUT | `photos/species`, `species/:name/cover`, `albums/cover`, `albums/shares`, `albums/framing`, `albums/place`, `people/:id/label`, `journeys/:id` |
| PATCH | `photos/:id`, `people/:id` |
| DELETE | `photos/species`, `species/:name`, `people/:id`, `people/:id/label`, `journeys/:id` |
| POST | `journeys`, `people`, `people/:id/faces`, `people/:id/match`, `people/:id/cover`, `people/:id/auto-faces/review` |
| POST | `faces/:id/assign`, `faces/:id/reject`, `faces/:id/unassign`, `faces/ignore`, `faces/restore` |
| POST | `admin/requests/:id/approve`, `deny`, `revoke` |

- Write bodies are JSON only. DELETE has no body. Writes use one shared helper.
- Thumbnails are cached as immutable. Originals and crops are cached privately for a time. Others use `no-cache`.

### Invite-only access

Requests are in `access_requests` (migration `0019`): `id`, unique lowercase `email`, `note`, `status`,
`created_at`, `decided_at`.

| Action | From status |
|---|---|
| enroll | inserts `pending` only. It never opens an old row again |
| approve | `pending`, `denied`, `revoked` |
| deny | `pending` |
| revoke | `approved` |

`POST /api/enroll` does these checks in order. No Worker call occurs before Turnstile passes.

1. Method: 405 if not POST.
2. Configuration.
3. Body limit 4 KB: 413.
4. JSON and shape: 400.
5. Turnstile: 403 unless it clearly passes.
6. One Worker `POST /enroll` with `READ_TOKEN` and `X-Client-IP`. Headers are built new.

- `GET /enroll` is a self-contained page with a CSP nonce. It gives 503 without the two Turnstile variables.
- The two enroll paths are the only public paths (Access Bypass application).
- Worker `POST /enroll` always gives 202 for a valid body, also for a known email or a full queue (200 pending).
  Thus nobody can list addresses.
- `ENROLL_LIMITER`: 5 in 60 s for each client IP, checked first. Without the binding there is no limit.
- The public route relays 202, 400 and 429. Other statuses become 502 `Upstream unavailable`.
- Admin routes give 404 to others, 409 for a wrong state or a lost race, 400 for deny or revoke of the admin.
- A Cloudflare failure gives 502 and leaves the row. The error carries no token or response body.
- Approve adds the email to the group (GET, change email includes, PUT, one retry on conflict).
- Revoke removes it and revokes the user sessions. Deny only sets the status.
- The admin list does not poll. The UI runs one decision at a time.

Known races (the group edit is read, then write):

- Revoke that fails at its second step leaves the row `approved`. Run it again.
- Two approvals, or a revoke and an approval, from two tabs can lose or restore an email. Revoke again.

Setup and rollout: [deployment](../deployment.md).

## Costs

| Action | D1 | Cloudflare API calls |
|---|---|---|
| Enroll | 1 indexed count (200 rows at most), 1 write at most | none |
| Admin list | 2 statements in 1 batch, 200 rows at most, no `OFFSET` | none |
| Approve | 1 key read, 1 write at most | 2 (1 if member, 4 with retry) |
| Revoke | 1 key read, 1 write at most | 3 (2 if not member, 5 with retry) |
| Deny | 1 key read, 1 write at most | none |

The browse path is unchanged. Access stops strangers at the edge. Turnstile, the Access API, the bypass and the
rate limiter cannot be measured locally.

### Album sharing

Each read is scoped for each user, the owner too. Figures come from `EXPLAIN QUERY PLAN` (`query-plans.test.ts`).

| Request | Cost |
|---|---|
| Thumbnail (hot path) | 1 D1 read (about 2 rows). `Cache-Control: private` and immutable, so one request per photo per browser |
| Original | One Worker subrequest (`GET /access/photo/:id`), about 2 rows |
| Single photo, faces, crop | Primary-key join (`photoAccess`), about 2 rows |
| Lists | One pass over the small `albums` table (the `OR` with `json_each(shared_with)` uses no index) |
| Edit checks | `idx_albums_owner_email`, only the user's albums |
| `GET /people` | `persons` scan, one photo key lookup per counted face |
| Person routes | 1 `persons` key read, plus one bounded face probe for another owner |
| Labels | One key probe per returned row that the caller does not own. `PUT` writes 1 row, `DELETE` removes 1 |
| Ingest photo | One `albums` point read. The first photo of an album writes `owner_email` once |
| PATCH photo, cover, shares | One `albums` key read. Shares also write one row |
| `GET /me` | Once per session, no D1 |
| JWT check in the Function | About 43 microseconds warm (Node, 2,000 runs). A cold start adds one certs fetch |

Measure with `wrangler tail` (`/thumbnails/:hash`) and `wrangler d1 insights pixdex`.

### Known weaknesses (hardening deferred)

- A forged-`kid` token can start a certs fetch while the endpoint fails (limit one per minute on the rotation path).
- The JWT `iss` claim is not checked. The signature and `aud` bind the token to this app.
- There is no stale JWKS grace. If the certs endpoint is down after the cache ends, each request gets 401.
- The originals access subrequest has no timeout.
- After a share ends, the browser can still show cached originals (`max-age=3600`) and thumbnails (immutable).
- The album hero keeps cover originals in IndexedDB with no end date, also after access ends.
- The Vite dev proxy forwards a client `X-Viewer-Email` when `DEV_VIEWER_EMAIL` and `OWNER_EMAIL` are not set.
- The Cloudflare API token needs one permission, "Access: Organizations, Identity Providers, and Groups Write".
