# Architecture

PixdeX is a browse and search UI for a personal photo collection. This file is a map. The details of each area are in
the [agent notes](#where-the-details-are).

## Parts

```
Your computer
  ├─ Ollama             vision and text models
  ├─ agent/sidecar/     Python services for faces and species (optional)
  ├─ agent/             Node and TypeScript: index photos, serve originals
  └─ cloudflared        tunnel for originals, on demand

Cloudflare
  ├─ Access             login (invite only)
  ├─ Pages              src/ (React UI) and functions/ (same-origin proxy)
  ├─ worker/            Hono Worker: ingest API and read API
  ├─ D1                 photo metadata and FTS5 search index
  └─ R2                 thumbnails, face crops, backup of the known gallery
```

- Cloudflare never stores original photos. They stay on local disk or in Google Drive.
- The cloud stores derived data only: metadata, captions, ratings, face embeddings and thumbnails.
- Browsers keep a copy of album cover originals for the album banner.
- You need your computer only to index photos and to open a local original.
- A Drive photo has an "Open in Google Drive" link. This link needs no tunnel.
- A photo from Google Photos has only a link to Google Photos.
- Journeys call public map services from the browser: OpenFreeMap, VersaTiles, OSRM and Photon. The Worker does
  not. Each has a fallback. See [journey](agents/journey.md).

| Folder | Contents |
|---|---|
| `src/` | React 19, Vite, Mantine, TanStack Query, react-router |
| `src/components/` | One component or folder for each screen and show |
| `src/services/api/WorkerApiClient.ts` | The only code that calls the backend, except the cover banner download |
| `src/types/api.ts` | Types of API responses |
| `src/test/` | Test helpers. Tests are in `__tests__/` folders next to the code |
| `functions/` | Pages Functions: the proxy `api/[[path]].ts`, Access checks, enroll pages |
| `worker/src/` | Routes (`index.ts`, `routes/`), D1 queries (`db/`), face matching (`people/`) |
| `worker/migrations/` | Numbered SQL files, registered in `migrations/index.ts` |
| `agent/src/` | Indexer. Entry point `cli.ts`. `move-album` is a separate script |

## Data flow

| Flow | Path |
|---|---|
| Index | files > `agent` > Ollama and sidecars > `POST /ingest/*` > Worker > D1 and R2 |
| Index (phone) | Photos > iPhone app (Core ML and Apple Foundation Models) > `POST /ingest/*` > Worker > D1 and R2 |
| Browse | browser > Pages `/api/*` > proxy adds the token and the viewer email > Worker read route |
| Write | browser > proxy (allowlist, JSON only) > Worker (checks the owner) > D1 |
| Original | browser > `/api/originals/:id` > access check > tunnel > agent > local file or Drive |
| Ask for access | `/enroll` > `POST /api/enroll` (Turnstile) > Worker > `access_requests` > admin decides |

- Ingest routes need `INGEST_TOKEN`. The proxy does not forward `/ingest/*`.
- The iPhone app is a second pusher next to the agent. It uses `INGEST_TOKEN_PHONE` on six routes only, for `iphone`
  photos only. See [iPhone app](agents/iphone-app.md).
- Read and write routes need `READ_TOKEN` and the `X-Viewer-Email` header (`worker/src/auth.ts`).
- Thumbnails are cached as immutable, because their address is the content hash.

## Where the details are

| Area | Note |
|---|---|
| Identity, sharing, write authorization, proxy allowlists | [access](agents/access.md) |
| UI layout, photo grids, URL state | [frontend](agents/frontend.md) |
| Album pages, cover banner, framing | [albums](agents/albums.md) |
| Search, timeline, dates, AI Search | [search](agents/search.md) |
| Derived tables, owner review, D1 rules | [database](agents/database.md) |
| Indexing, Drive, originals, thumbnails | [indexing](agents/indexing.md) |
| Faces, names, ignore, covers | [people](agents/people.md) |
| Face matching, auto-match review | [matching](agents/matching.md) |
| Known personalities | [known](agents/known.md) |
| Species | [species](agents/species.md) |
| Dashboard facts, daily pick | [insights](agents/insights.md) |
| Shared show player, music and video | [shows](agents/shows.md) |
| People Galaxy | [galaxy](agents/galaxy.md) |
| Album slideshow | [slideshow](agents/slideshow.md) |
| Face mosaic | [mosaic](agents/mosaic.md) |

The reasons for the first design are in
[the design spec](superpowers/specs/2026-09-18-pixdex-local-cloud-redesign-design.md).

## Configuration

Never put the `VITE_` prefix on a server secret. [Deployment](deployment.md) tells you how to set these values.

### Pages secrets and root `.env`

| Variable | Use |
|---|---|
| `WORKER_URL`, `READ_TOKEN` | Reach the Worker |
| `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` | Verify the Access identity. Both are necessary |
| `ORIGINALS_BASE_URL`, `ORIGINALS_TOKEN` | Originals server (optional) |
| `ACCESS_CLIENT_ID`, `ACCESS_CLIENT_SECRET` | Access service token for the tunnel hostname (optional) |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | Enroll page. Without both, enroll is off |
| `DEV_VIEWER_EMAIL` | Local development only |

### `agent/.env`

| Variable | Use |
|---|---|
| `CLOUDFLARE_API_BASE_URL`, `INGEST_TOKEN` | Push to the Worker |
| `OWNER_EMAIL` | Album owner. Necessary to index. Also the viewer for `serve-originals` and `index-status` |
| `READ_TOKEN` | Read from the Worker |
| `OLLAMA_*`, `GOOGLE_OAUTH_*` | Models, Google Drive and Google Photos |
| `ORIGINALS_PORT`, `ORIGINALS_TOKEN` | Originals server. It and the Google OAuth callback listen on loopback only |
| `FACE_SIDECAR_URL` | Without it, face scans are off |
| `SPECIES_SIDECAR_URL` | Without it, species scans are off |

### Worker

| Item | Contents |
|---|---|
| Secrets | `READ_TOKEN`, `INGEST_TOKEN`, `ADMIN_EMAIL`, `CF_API_TOKEN`, `CF_ACCOUNT_ID`, `CF_ACCESS_GROUP_ID` |
| `INGEST_TOKEN_PHONE`, `INGEST_TOKEN_PHONE_NEXT` | Phone tokens (the second is for rotation). Valid on 6 ingest routes, for `iphone` photos only. Stored in the iOS Keychain, never in a browser |
| `CF_API_TOKEN` | As sensitive as the admin login |
| `OWNER_EMAIL` | The Worker does not read it. Delete an old secret of that name |
| `worker/wrangler.toml` | `[[ratelimits]]` bindings, for example `ENROLL_LIMITER` and `MOSAIC_LIMITER` |

Change the `namespace_id` of a rate limiter only if the account already uses that id.
