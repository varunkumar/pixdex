/** Raise this when a fact definition or a cached shape changes: older cache rows are then recalculated. */
export const INSIGHTS_VERSION = 3;
/** A tile topic is calculated again when its cycle of this many India days ends. */
export const CYCLE_DAYS = 30;
const DAY_MS = 86_400_000;
/**
 * `date_time` holds the camera clock read as India time and saved as UTC (all indexing used a machine set to
 * India time), so adding this gives the camera clock again.
 */
export const CAMERA_OFFSET_MINUTES = 330;
/**
 * A photo with this combined score or more is a "hit". Chosen from the live library on 2026-11-28: 16% of 15,742
 * photos score 7 or more (only 2.9% score 8 or more). The frontend writes "7+" in factText.ts: change both.
 */
export const HIT_SCORE = 7;

/** The India date (YYYY-MM-DD) at `now`. */
export function indiaDate(now: Date): string {
  return new Date(now.getTime() + CAMERA_OFFSET_MINUTES * 60_000).toISOString().slice(0, 10);
}

/** `column` (a photos album column) is one of the albums the user owns. Binds the email. Shared albums do not count. */
export const ownedSql = (column: string): string => `${column} IN (SELECT name FROM albums WHERE owner_email = ?)`;

/**
 * The start of every date-based insight: `o` is the owner's photos with the camera time `t`
 * ('YYYY-MM-DD HH:MM:SS'), `d` those with a believable date. `t` is NULL for text SQLite cannot read as a date,
 * so such rows fail both bounds. Binds the owner email, then today's India date.
 */
export const datedCte = (columns: string): string =>
  `WITH o AS (SELECT ${columns}, datetime(date_time, '+${CAMERA_OFFSET_MINUTES} minutes') AS t FROM photos WHERE ${ownedSql('album')}),
d AS (SELECT * FROM o WHERE t >= '1990-01-01' AND t < date(?, '+2 days'))`;

/**
 * The first India day of the cycle that holds `today`. `offset` (days) moves the cycle, so that topics with
 * different offsets are calculated on different days.
 */
export function periodStart(today: string, offset: number): string {
  const day = Date.parse(`${today}T00:00:00Z`) / DAY_MS;
  const into = (((day - offset) % CYCLE_DAYS) + CYCLE_DAYS) % CYCLE_DAYS;
  return new Date((day - into) * DAY_MS).toISOString().slice(0, 10);
}

const UPSERT_SQL = `INSERT INTO insights_cache (email, topic, day, version, data, computed_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(email, topic) DO UPDATE SET day = excluded.day, version = excluded.version, data = excluded.data, computed_at = excluded.computed_at`;

/**
 * The cached text for (user, topic) when it was built for `key` with `version`, else `build()`, which then replaces
 * the row. The text is not parsed. One primary-key read; one upsert on a miss.
 */
export async function cachedText(
  db: D1Database,
  email: string,
  topic: string,
  key: string,
  version: number,
  build: () => Promise<string>
): Promise<string> {
  const row = await db
    .prepare('SELECT data FROM insights_cache WHERE email = ? AND topic = ? AND day = ? AND version = ?')
    .bind(email, topic, key, version)
    .first<{ data: string }>();
  if (row) return row.data;
  const data = await build();
  await db.prepare(UPSERT_SQL).bind(email, topic, key, version, data, new Date().toISOString()).run();
  return data;
}

/**
 * The cached value for (user, topic) when it was built for `period` with the current version, else `build()`, which
 * then replaces the row. A value that `isEmpty` accepts is kept for `today` only (stored as `empty:<today>`), so a
 * new library does not wait a whole period. One primary-key read; one upsert on a miss. Two first requests may both
 * build.
 */
export async function cached<T>(
  db: D1Database,
  email: string,
  topic: string,
  period: string,
  today: string,
  build: () => Promise<T>,
  isEmpty: (value: T) => boolean
): Promise<T> {
  const row = await db
    .prepare('SELECT data FROM insights_cache WHERE email = ? AND topic = ? AND day IN (?, ?) AND version = ?')
    .bind(email, topic, period, `empty:${today}`, INSIGHTS_VERSION)
    .first<{ data: string }>();
  if (row) return JSON.parse(row.data) as T;
  const value = await build();
  await db
    .prepare(UPSERT_SQL)
    .bind(email, topic, isEmpty(value) ? `empty:${today}` : period, INSIGHTS_VERSION, JSON.stringify(value), new Date().toISOString())
    .run();
  return value;
}
