import type { Context } from 'hono';
import * as z from 'zod/mini';
import type { Env } from '../types';
import { albumRole, userOf } from '../access';
import { canEditPhoto, photoAccess, visibleAlbumsSql } from '../db/visibility';
import { favouritesEntry, isFavoriteSql, isFavouritesAlbum } from '../db/favorites';
import { putFavouritesCover } from './favorites';
import { parseFraming } from '../db/framing';
import { primaryTextForRow, serializePhoto, searchTextForRow, type PhotoRow } from '../db/photos';
import { PALETTE_FOR_PHOTO_SQL } from '../db/colors';

export async function getPhotoRoute(c: Context<{ Bindings: Env }>) {
  const id = c.req.param('id');
  const user = userOf(c);
  // The album comes from a primary-key join (photoAccess) that also yields canEdit: no albums scan, no second query.
  const access = photoAccess(user, 'p');
  // The favourite flag rides in the same statement (one more primary-key probe), so there is no second round trip.
  // The dominant colors (at most 3 primary-key rows) are read at the same time; they are dropped with a 404.
  const [row, colors] = await Promise.all([
    c.env.DB.prepare(
      `SELECT p.*, va.owner_email AS va_owner_email, ${isFavoriteSql('p.id')} FROM photos p${access.join} WHERE p.id = ?${access.where}`
    )
      .bind(user.email, id, ...access.params)
      .first<PhotoRow & { va_owner_email: string | null; is_favorite: number }>(),
    c.env.DB.prepare(PALETTE_FOR_PHOTO_SQL).bind(id).all<{ color: string; hex: string; share: number }>(),
  ]);
  if (!row) {
    return c.text('Not Found', 404);
  }
  // Null means "not computed yet", so the browser computes a preview itself.
  const palette = row.palette_version == null ? null : colors.results.map((r) => ({ name: r.color, hex: r.hex, share: r.share }));
  return c.json({ ...serializePhoto(row, canEditPhoto(user, row.album, row.va_owner_email), row.is_favorite === 1), palette });
}

interface AlbumRow {
  name: string;
  photo_count: number;
  cover_photo_id: string;
  content_hash: string | null;
  latest_date: string | null;
  owner_email: string | null;
  shared_with: string | null;
  cover_framing: string | null;
}

// Whitelisted ORDER BY clauses; the sort query param never reaches SQL directly.
const ALBUM_ORDER: Record<string, string> = {
  date: 'COALESCE(latest_date, newest_indexed) DESC, name',
  name: 'name COLLATE NOCASE, name',
  count: 'photo_count DESC, name COLLATE NOCASE',
  indexed: 'newest_indexed DESC, name',
  rating: 'avg_score IS NULL, avg_score DESC, name COLLATE NOCASE',
};

const tagList = z.array(z.string().check(z.trim(), z.minLength(1), z.maxLength(60))).check(z.maxLength(30));

// Every field is optional; an omitted one is left alone and null (or empty) clears the override.
const reviewBody = z
  .partial(
    z.object({
      userRating: z.nullable(z.int().check(z.minimum(1), z.maximum(5))),
      caption: z.nullable(z.string().check(z.trim(), z.maxLength(80))),
      subjects: z.nullable(tagList),
      tags: z.nullable(tagList),
    }),
  )
  .check(z.refine((v) => Object.keys(v).length > 0, { error: 'nothing to update' }));

const coverBody = z.object({ album: z.string().check(z.minLength(1)), photoId: z.string().check(z.minLength(1)) });

function parseShared(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const dedupe = (items: string[]) => [...new Map(items.map((i) => [i.toLowerCase(), i])).values()];

/** Human review of one photo: star rating and overrides for title, subjects and tags. */
export async function patchPhotoRoute(c: Context<{ Bindings: Env }>) {
  const parsed = reviewBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: z.flattenError(parsed.error) }, 400);
  const edit = parsed.data;

  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT * FROM photos WHERE id = ?').bind(id).first<PhotoRow>();
  if (!row) return c.text('Not Found', 404);
  const role = await albumRole(c.env.DB, userOf(c), row.album ?? null);
  if (role === null) return c.text('Not Found', 404);
  if (role !== 'owner') return c.text('Forbidden', 403);

  if ('userRating' in edit) row.user_rating = edit.userRating ?? null;
  if ('caption' in edit) row.user_caption = edit.caption || null;
  if ('subjects' in edit) row.user_subjects = edit.subjects?.length ? JSON.stringify(dedupe(edit.subjects)) : null;
  if ('tags' in edit) row.user_tags = edit.tags?.length ? JSON.stringify(dedupe(edit.tags)) : null;

  // search_text is rebuilt so a corrected species stops matching the model's wrong one.
  row.search_text = searchTextForRow(row);
  row.search_primary = primaryTextForRow(row);
  await c.env.DB.prepare(
    `UPDATE photos SET user_rating = ?, user_caption = ?, user_subjects = ?, user_tags = ?, search_text = ?, search_primary = ?
     WHERE id = ?`
  )
    .bind(row.user_rating ?? null, row.user_caption ?? null, row.user_subjects ?? null, row.user_tags ?? null, row.search_text, row.search_primary, id)
    .run();
  // The owner's own heart must survive a review edit: the browser may replace its cached photo with this response.
  const fav = await c.env.DB.prepare('SELECT 1 AS ok FROM favorites WHERE user_email = ? AND photo_id = ?').bind(userOf(c).email, id).first();
  return c.json(serializePhoto(row, true, fav !== null));
}

export async function putAlbumCoverRoute(c: Context<{ Bindings: Env }>) {
  const parsed = coverBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'album and photoId are required' }, 400);
  const { album, photoId } = parsed.data;
  // Favourites has no albums row: its cover belongs to the caller and lives in favorite_prefs.
  if (isFavouritesAlbum(album)) return putFavouritesCover(c, photoId);

  const role = await albumRole(c.env.DB, userOf(c), album);
  if (role === null) return c.text('Not Found', 404);
  if (role !== 'owner') return c.text('Forbidden', 403);

  const photo = await c.env.DB.prepare('SELECT album FROM photos WHERE id = ?')
    .bind(photoId)
    .first<{ album: string | null }>();
  if (!photo || photo.album !== album) return c.json({ error: 'Photo is not in this album' }, 400);

  await c.env.DB.prepare(
    `INSERT INTO album_covers (album, photo_id) VALUES (?, ?)
     ON CONFLICT(album) DO UPDATE SET photo_id = excluded.photo_id`
  )
    .bind(album, photoId)
    .run();
  return c.json({ album, photoId });
}

export async function getAlbumsRoute(c: Context<{ Bindings: Env }>) {
  // The rich, paginated shape is opt-in (limit or offset present). A bare request
  // keeps the original list of names so an older cached frontend does not break.
  const user = userOf(c);
  const v = visibleAlbumsSql(user);
  const filter = { where: ` WHERE name IN ${v.sql}`, and: ` AND name IN ${v.sql}`, params: v.params };
  const wantsPage = c.req.query('limit') !== undefined || c.req.query('offset') !== undefined;
  if (c.req.query('names') === '1' || !wantsPage) {
    const result = await c.env.DB.prepare(`SELECT name FROM albums${filter.where} ORDER BY name`)
      .bind(...filter.params)
      .all<{ name: string }>();
    return c.json({ albums: result.results.map((r) => r.name) });
  }

  const limit = Math.min(Math.max(Math.floor(Number(c.req.query('limit'))) || 12, 1), 48);
  const offset = Math.max(Math.floor(Number(c.req.query('offset'))) || 0, 0);

  const orderBy = ALBUM_ORDER[c.req.query('sort') ?? ''] ?? ALBUM_ORDER.date;
  const only = c.req.query('name');

  // The `albums` table is maintained by triggers (migration 0015): cover, newest date and average score
  // are already worked out per album, so a page reads at most one row per album and never touches photos.
  // Favourites is a virtual album (no albums row). When the caller has a visible favourite it is item 0 of the list:
  // it takes one slot of page 1, and `total` counts it. Every page then needs to know that, so the summary runs on each
  // list page (+1 statement, bounded by the favourites cap; see favouritesSummary). The real albums are read from
  // offset-1 with one extra row, and the page is cut to `limit` below.
  // Favourites has no index time, so the "indexed" sort leaves it out of the list.
  const wantsFavourites = isFavouritesAlbum(only) || (!only && c.req.query('sort') !== 'indexed');
  const realOffset = only ? offset : Math.max(offset - 1, 0);
  const realLimit = only ? limit : limit + 1;
  const [rows, totalRow, favourites] = await Promise.all([
    isFavouritesAlbum(only)
      ? Promise.resolve({ results: [] as AlbumRow[] })
      : c.env.DB.prepare(
          `SELECT name, photo_count, cover_photo_id, content_hash, latest_date, owner_email, shared_with, cover_framing FROM albums
           ${only ? 'WHERE name = ?' : ''}${only ? filter.and : filter.where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`
        )
          .bind(...(only ? [only] : []), ...filter.params, realLimit, realOffset)
          .all<AlbumRow>(),
    // Counts every visible album, not just a filtered one.
    c.env.DB.prepare(`SELECT COUNT(*) AS total FROM albums${filter.where}`)
      .bind(...filter.params)
      .first<{ total: number }>(),
    wantsFavourites ? favouritesEntry(c.env.DB, user) : Promise.resolve(null),
  ]);
  const hasFavourites = !!favourites && (isFavouritesAlbum(only) || favourites.photoCount > 0);
  // The entry is drawn on page 1 only; on later pages it only shifts the real albums by one.
  const lead = hasFavourites && (only || offset === 0) ? [favourites] : [];
  // With the entry: page 1 is the entry and limit-1 albums, later pages start one album earlier. Without it: the rows
  // were read from `offset` on page 1, and from offset-1 (one row too early) on later pages.
  const real = only
    ? rows.results
    : hasFavourites
      ? rows.results.slice(0, offset === 0 ? limit - 1 : limit)
      : offset === 0
        ? rows.results.slice(0, limit)
        : rows.results.slice(1, limit + 1);

  return c.json({
    albums: [...lead, ...real].map((r) => {
      if ('virtual' in r) return r;
      const owns = r.owner_email === user.email;
      return {
        name: r.name,
        photoCount: r.photo_count,
        coverPhotoId: r.cover_photo_id,
        coverThumbnailUrl: r.content_hash ? `/thumbnails/${r.content_hash}` : null,
        latestDate: r.latest_date ?? null,
        coverFraming: parseFraming(r.cover_framing, r.content_hash),
        role: owns ? ('owner' as const) : ('viewer' as const),
        ...(owns ? { sharedWith: parseShared(r.shared_with) } : { ownerEmail: r.owner_email }),
      };
    }),
    total: (totalRow?.total ?? 0) + (!only && hasFavourites ? 1 : 0),
  });
}
