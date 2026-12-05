# Agent: known personalities

Read this file before you change the known-people gallery, its commands, routes or the `known=` filter.
The core rules are in [`AGENTS.md`](../../AGENTS.md). [Face matching](matching.md) covers the owner's own people.

## Parts

| Part | Contents |
|---|---|
| `agent/known/people.json` | Curated list: Wikidata ids, sorted by name, one object per line, 200 entries or more |
| `agent/known/README.md` | How to curate the list |
| `agent/src/known/list.ts` | `known-search`, `known-add`, `known-check` |
| `agent/src/known/buildGallery.ts`, `matcher.ts`, `loadKnownGallery.ts` | Gallery build and matching |
| `agent/src/known/pick/` | `known-pick`: manual face picker |
| `agent/.index-state/known-gallery.json` | The local gallery (not committed) |
| `worker/src/routes/known.ts`, `worker/src/db/known.ts` | `GET /people/known`, the `known=` filter |
| Migration `0018_known_people.sql` | `known_people`, `faces.known_id`, `faces.known_score`, `idx_faces_known_photo` |

## Rules

- A known match is only a suggestion ("looks like"). It never sets `person_id` or `assign_status`.
- Matching runs only on the agent. The Worker never loops over embeddings to match.
- The Worker never parses the gallery backup and does not use D1 for it.
- Manage `people.json` only through the CLI. Do not type ids from memory.
- The gallery routes and `/ingest/*` need the ingest token and stay out of the proxy allowlist.
- `known-pick` listens on 127.0.0.1 only. A random token per run is needed on each call, the Host header is checked and
  there is no CORS. Embeddings never leave the machine: the page gets boxes, not vectors.

## Behaviour

### Matching

- `scanFaces` matches each kept face with the local gallery and posts `known: {id, score}` only for a sure match.
- No gallery or a corrupt one means no matching. A corrupt one warns once.
- A gallery from a different face model warns once per run and posts no `known`. A bad embedding skips that face.
- Constants: `KNOWN_THRESHOLD` 0.6 and `KNOWN_MARGIN` 0.05 (`matcher.ts`). They are initial values: tune them from
  `backfill-known --dry-run`. The threshold was 0.5, but then only children matched at 0.50 to 0.54 in a family library.
- A rescan (`index-*`, `backfill-faces --recrop`) on a machine without the gallery resets known matches on unassigned
  and auto faces. `backfill-known` restores them. A confirmed face keeps its values.

### Commands (from `agent/`)

| Command | Use |
|---|---|
| `known-search`, `known-add`, `known-check [--offline]` | Curate the list |
| `build-known-gallery [--rebuild <id>...] [--retry-excluded] [--full]` | Build the gallery |
| `known-pick [--id <Q-id>...] [--port <n>]` | Pick faces for excluded people |
| `known-gallery-push`, `known-gallery-pull [--force]` | R2 backup. Pull needs `--force` to overwrite |
| `backfill-known [--dry-run] [--rescore] [--page-size <n>]` | Match stored embeddings |

- `known-check` applies the Worker limits: name 1 to 200 characters, 20 aliases of 1 to 100.
- Use `--rescore` after a threshold change, after you remove a person, or after `--rebuild`. It also clears old matches.
- `--page-size` is 1 to 100. The list has 405 people.

### Gallery build

- It is incremental. It starts from the local file, else the R2 backup (`--full` starts over).
- It pushes to R2 once at the end if the gallery changed or R2 has no backup. A push failure only warns.
- An R2 read error other than 404 stops the build. A model mismatch means a full rebuild. A corrupt object is ignored.
- A person with fewer than 3 usable, openly licensed photos is excluded and recorded (`excluded`). `--rebuild` and
  `--retry-excluded` try again.
- Only `jpg`, `jpeg`, `png` and `webp` files are used.
- Group photos (2 to 12 faces, `MAX_GROUP_FACES`): take the one face that matches the single-face references at 0.5 or
  more (`GROUP_MIN_COSINE`) and leads by 0.1 (`GROUP_MARGIN`). At most 15 photos per person (`GROUP_PHOTO_LIMIT`).
- `known-pick` trusts the picks (no outlier filter, warns below cosine 0.3), needs `MIN_REFS`, stores at most
  `MAX_REFS`, writes atomically, never changes other people, and pushes on exit.
- `backfill-known` restores from R2 when the local file is missing. Scan commands never use R2.

### Wikimedia limits

- `WIKIMEDIA_CONTACT` (optional, `agent/.env` only, never logged) goes in the User-Agent
  `face-gallery-builder/0.1 (<contact>)`.
- Request pacing: 1.5 s with a contact, 6.5 s without (200 against 10 requests per minute). It doubles to 8 s after 429.
- Claims and image info are batched (50 per call, `MAX_QUERY_CHARS` 6000), about 4 requests per person.
- 429 and 503 honour `Retry-After`, 6 attempts, then `RateLimitedError`. 5 such people in a row stop the build.

### Routes

| Route | Contents |
|---|---|
| `POST /ingest/known-people` | Upsert 1 to 500 people |
| `POST /ingest/faces` | Optional `known: {id, score}` per face. Unknown ids are dropped |
| `POST /ingest/faces/known` | Set or clear up to 200 matches (`knownId: null` clears). An unknown id gives 400 |
| `POST /ingest/faces/embeddings` | Backfill page: `limit` 100 at most, scan window 5,000 rowids, `X-Next-Cursor` |
| `PUT`, `GET /ingest/known-gallery`, `GET .../status` | R2 object `known/gallery.json`, 64 MB cap (413), empty body 400 |
| `GET /people/known` | People with a matched face in a visible photo. `photoCount` is distinct photos |

- `known=<Q1,Q2>` on `/search`, `/timeline` and `/timeline/buckets` is an AND filter. It shares the cap of 5 with
  `people`. Extra ids are dropped, never a 400. An unknown id gives no results.

## Costs

| Request | D1 rows |
|---|---|
| `POST /ingest/known-people` | 0 read, up to 500 written |
| `POST /ingest/faces` | One `json_each` lookup, only when a face has `known` |
| `POST /ingest/faces/known` | At most 200 key reads and 200 face rows. Writes only changed rows |
| `POST /ingest/faces/embeddings` | At most `limit` rows and one `max(rowid)`, 0 written |
| `GET /people/known` | 2 statements, one index row and one photo key lookup per matched face |

- `GET /people/known` cost follows the global count of matched faces, not the viewer's photos.
- The `known=` filter adds one subquery on `idx_faces_known_shown`.
- Agent matching: about 3.3 ms per face (405 people x 10 references, synthetic gallery).
- Gallery backup: about 11 MB. One R2 put per changed build, one get per restore, one head per unchanged build.
- Not measured: CPU and BLOB decode of the embeddings route, backfill time (estimate 1 to 3 minutes for 5K photos),
  how many people reach the gallery, and behaviour with a real library (the UI was checked on mock data, light and
  dark).
- Check after deploy with `wrangler tail`. Lower `--page-size` if the route nears 10 ms CPU.
