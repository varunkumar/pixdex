# Relink local photos to Google Drive: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Change the source of indexed local photos to Google Drive. Match each photo by content hash. Do not
analyze or upload anything again.

**Why:** 56 albums in the index come from local disks. The same files are now in Drive (folder `RobinStudio`). After
the switch, the owner can move or delete the local copies. The originals server then reads them from Drive.

**Architecture:** A new agent command `relink-drive` lists Drive folders (no download). Drive gives a SHA-256 for each
file. The command sends batches of `{hash, driveFileId}` to a new route `POST /ingest/relink`. The route updates only
rows that match by `content_hash` and have `source = 'local'`.

**Tech Stack:** Node and TypeScript agent, Hono Worker, D1, zod/mini, Vitest.

## Facts that shape the design

- `photos.content_hash` is UNIQUE. One row per hash. A new ingest would overwrite the row and run the analysis again.
  The relink route must not use `POST /ingest/photo`.
- Drive photos have `source = 'google_drive'`, a `drive_file_id` and a null `path`. The originals server
  (`agent/src/originals/server.ts`) uses the Drive branch when `source = 'google_drive'` and `driveFileId` is set.
- `move-album` and `POST /ingest/relocate` only work on `source = 'local'` rows and local paths. They cannot do this.
- Album, owner edits, faces, species and thumbnails stay as they are. Only `source`, `drive_file_id` and `path` change.
- The `albums` triggers fire on `UPDATE OF album, date_time, ...`. They do not fire for these columns.
- The FTS trigger `photos_au` fires on every update. It rewrites one FTS row for each matched photo. `relocate` has
  the same cost.

## Global Constraints

- Work on branch `feature/relink-drive`. Never push to `main`. Open one pull request at the end. Run `npm run bump` once.
- Use ASD-STE100 English. No em dashes. Commits end with
  `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. The PR body ends with
  `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- In `worker/`, import zod as `import * as z from 'zod/mini'`.
- No new migration is needed. No column or index changes.
- The route is an `/ingest/*` route. Do not add it to the Pages proxy allowlist. Use the ingest token.
- The agent never writes a photo outside the album names the owner passed. Dry run is the default (see Task 2).
- Read `docs/agents/indexing.md` and `docs/agents/database.md` before you start.
- After code changes, update `docs/agents/indexing.md` and `docs/indexing.md`. Run `graphify update .`.

## Performance review (Worker CPU and D1)

- **Rows read per request:** at most 100 (one `SELECT ... WHERE content_hash IN (json_each)`, through the UNIQUE index).
- **Rows written per request:** at most 100 (one set-based `UPDATE`). Each write also rewrites one FTS row.
- **Request size:** at most 100 entries of about 80 bytes. JSON parse is about 8 KB. This is far below 10 ms CPU.
- **No loops over embeddings, no blobs, no table scans, no N+1.** The agent sends one request for each 100 hashes.
- **Total for 3,961 photos:** about 40 requests, 3,961 row reads, 3,961 row writes (plus FTS). One-time.
- **Cannot be measured locally:** D1 write cost and FTS rewrite time. Measure with `wrangler tail` and
  `wrangler d1 insights` during the first run. Run it on one small album first.

## Task 1: Worker route `POST /ingest/relink`

**Files:**
- Create: `worker/src/routes/ingest-relink.ts`, `worker/test/ingest-relink.test.ts`
- Modify: `worker/src/index.ts` (add `app.post('/ingest/relink', ingestRelinkRoute)` next to `/ingest/relocate`)

**Interfaces:**
- Produces: request `{ items: { hash: string; driveFileId: string }[]; dryRun?: boolean }`, `items` length 1 to 100.
- Produces: response `{ matched: number; updated: number; alreadyDrive: number }`.
  - `matched`: rows with this hash and `source = 'local'`.
  - `alreadyDrive`: rows with this hash that already have `source = 'google_drive'`.

- [ ] **Step 1: Write failing tests** in `worker/test/ingest-relink.test.ts`:
  - `relinks a local photo by hash and clears its path`: row goes to `source='google_drive'`, `drive_file_id` set, `path` null. Album, `user_*` columns and `content_hash` do not change.
  - `dry run counts matches and writes nothing`.
  - `ignores hashes that are not in the index`.
  - `does not touch iphone, google_photos or google_drive rows` (counts `alreadyDrive` for the last one).
  - `rejects more than 100 items and an empty driveFileId` (400).
  - `requires the ingest token` (401).
- [ ] **Step 2: Run** `cd worker && npx vitest run test/ingest-relink.test.ts`. Expected: FAIL (route missing).
- [ ] **Step 3: Implement** `ingestRelinkRoute(c)`. Validate with zod/mini. Use one statement:
  `WITH m AS (SELECT json_extract(value,'$.hash') h, json_extract(value,'$.driveFileId') d FROM json_each(?1)) UPDATE photos SET source='google_drive', drive_file_id=(SELECT d FROM m WHERE h=photos.content_hash), path=NULL WHERE source='local' AND content_hash IN (SELECT h FROM m)`.
  Count `matched` and `alreadyDrive` with a read on the same CTE. Check `EXPLAIN QUERY PLAN` uses the UNIQUE index.
- [ ] **Step 4: Run** `cd worker && npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): add POST /ingest/relink`.

## Task 2: Agent command `relink-drive`

**Files:**
- Create: `agent/src/google/relinkDrive.ts`, `agent/src/relinkDriveCli.ts`, `agent/test/relinkDrive.test.ts`
- Modify: `agent/src/cloudflareClient.ts` (add `relinkPhotos(items, dryRun)`), `agent/src/cli.ts` (command and usage line)

**Interfaces:**
- Consumes: `DriveScanner` (list only, no download) and `image.sha256`, `image.id`, `image.folderPath`.
- Consumes: Task 1 route.
- Produces: `pixdex-agent relink-drive --folder <id-or-url> [--exclude <glob>]... [--album <name>]... [--apply]`.

- [ ] **Step 1: Write failing tests** (fake scanner and fake client):
  - `sends hash and Drive file id in batches of 100`.
  - `dry run is the default and sends dryRun true`. Only `--apply` writes.
  - `--album limits the run to the named albums` (uses `albumFromDrivePath`).
  - `skips files without a Drive sha256 and counts them`.
  - `writes a relink file before the first write`: `agent/.index-state/relink-<timestamp>.json` holds each `{hash, driveFileId}` sent.
  - `prints a summary: Drive files, matched, updated, already Drive, not in index`.
- [ ] **Step 2: Run** `cd agent && npx vitest run test/relinkDrive.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Reuse the scanner options of `index-drive` (`--exclude`, Processed rule, RAW skip).
  Undo: the local files are not touched, so the old `path` can be rebuilt from disk. The relink file is the record of
  what changed. `agent/.index-state/` is already git-ignored.
- [ ] **Step 4: Run** `cd agent && npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(agent): add relink-drive command`.

## Task 3: Docs and checks

- [ ] Update `docs/agents/indexing.md` (new command, route, rule: never use ingest for a source change) and `docs/indexing.md` (how to run it).
- [ ] Run `npm run lint`, root, worker and agent tests, `graphify update .`, `npm run bump`.
- [ ] Commit, push the branch and open a pull request. State the performance review in the PR body.

## Run order for the owner (after the PR is merged)

1. Dry run on `RobinStudio` with the 56 album names: `relink-drive --folder <RobinStudio id> --album <name>...`.
   Expect about 3,961 matches. Read the counts.
2. `--apply` on one small album (for example `Trinity Initial`, 1 photo). Open a photo in the web app. Check that the original loads.
3. `--apply` on all 56 albums.
4. Only then move or delete local copies. Keep one backup until all originals load.

## Open risks

- A local photo that is edited in Drive has a different hash. It stays `local`. The dry run shows the count.
- Drive files in a folder next to a `Processed` folder are not listed. Their hashes do not match. They stay `local`.
- Files in Drive without a SHA-256 (Google-native files) cannot match.
