# Agent: database, derived tables and D1 rules

Read this file before you write a query, add a migration or change owner edits.
The core rules are in [`AGENTS.md`](../../AGENTS.md). Paths are relative to the repository root.

## Parts

| Part | Contents |
|---|---|
| `worker/migrations/NNNN_*.sql`, `migrations/index.ts` | Numbered migrations and their register |
| `worker/migrations/albums.ts` | Generator of the trigger SQL in `0015_albums.sql` |
| `worker/src/db/` | Queries. `db/photos.ts` has the photo queries |
| `worker/src/db/rating.ts` | The combined score |
| `PATCH /photos/:id` (`routes/photos.ts`) | Owner edits |
| `worker/test/query-plans.test.ts`, `test/schema.test.ts` | Plan and schema tests |

## Rules

### Migrations

- Add the next numbered file and register it in `migrations/index.ts`.
- Keep migrations additive. [Deployment](../deployment.md) tells you how they go live.

### Derived tables

- `albums` and `counters` belong to triggers on `photos` and `album_covers`. Never write them from route code.
- Exception: the owner edits `albums.owner_email`, `shared_with` and `cover_framing`. See [access](access.md).
- Change the trigger SQL only in `migrations/albums.ts`. A test fails if `0015_albums.sql` differs.
- To add a column:
  1. Add it in `albums.ts`.
  2. Add an additive `ALTER TABLE` migration.
  3. Drop and recreate the triggers in a new numbered migration, because they use `IF NOT EXISTS`.

### Owner edits

- `favorites` and `favorite_prefs` (migration 0028) are per-user tables, not derived. See [favourites](favourites.md).
- Ingest and the agent never write `user_*` columns. Ingest indexes the override when one exists.
- Rank with `db/rating.ts`, not with `aesthetic_score`. A reason: the owner's stars must count.

### D1 reads

- Look up a list of ids with `json_each(?) j CROSS JOIN faces f ON f.id = j.value`. A reason: `id IN (SELECT ...)`
  next to a status filter scanned every unassigned face (about 1,500 reads for a few ids).
- In per-photo queries on `faces`, write `+assign_status`, so the weak status index is not used.
- Do not use `UPDATE ... FROM <cte>`, which scans the table. Update by `id IN (...)` with correlated lookups.
- Do not rank every photo of a page's albums with a window function. It added about 9k reads.

## Behaviour

### Derived tables (migration 0015)

- `albums` has one row per album: `photo_count`, cover photo and thumbnail hash, `latest_date`, `newest_indexed`,
  `avg_score`.
- `counters` holds the `photos` total.
- `species_photos` (migration 0033) has one row for each effective species of a photo. See [species](species.md).
- `GET /albums`, the album name list and the unfiltered search total read these rows.
- A write that changes album, date, `last_indexed` or a score recalculates only that album.
- Relocate (path only) and face scan updates do not fire the triggers.
- `npm run gen:albums-migration` (in `worker/`) generates the SQL.
- `idx_photos_album_cover` (migration `0014`) serves albums. `0013` did nothing, because `0001` had the index.
- `idx_photos_last_indexed` serves the unfiltered newest-first list.

### Owner edits (migration 0007)

- `user_rating` (1 to 5), `user_caption`, `user_subjects`, `user_tags`. NULL means no override.
- `PATCH /photos/:id` stores them and rebuilds `search_text` from the effective values (`searchTextForRow`).
- `serializePhoto` returns effective `subjects`, `tags`, `shortCaption`, plus `userRating`, `combinedScore`,
  `overrides`.
- Combined score: `0.7 * stars * 2 + 0.3 * aesthetic`, or aesthetic alone. Search `sort=rating`, album average and
  daily pick use it.

## Costs

- Each triggering photo write reads about one index entry per photo in that album.
- A filtered search still does `COUNT(*)`. Scoped requests also skip the `counters` shortcut.
- The browser keeps list data for 2 minutes (`staleTime`). Mutations invalidate what they change.
- On 2026-11-28 the account used the Workers Paid plan. These free limits apply if it returns to free.
- Free tier: 5M rows read per day. After the limit, every route gives 500 until midnight UTC.

Measure in production (from `worker/`):

```bash
npx wrangler d1 insights pixdex --timePeriod 1d --sort-type sum --sort-by reads --limit 12 --json
npx wrangler d1 execute pixdex --remote --json --command "..."   # read meta.rows_read
npx wrangler tail pixdex-worker --format json                   # cpuTime per request
```

`wrangler d1 insights` is sampled, so its totals are not exact.
