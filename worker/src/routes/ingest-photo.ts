import type { Context } from 'hono';
import * as z from 'zod/mini';
import type { Env } from '../types';
import { isPhoneCaller } from '../auth';
import { cameraTime } from '../db/cameraTime';
import { isFavouritesAlbum } from '../db/favorites';
import { replacePalettesStatements } from '../db/colors';
import { effectiveSpecies } from '../db/species';
import { buildPrimaryText, buildSearchText, effectiveText, ingestPhotoSchema, speciesWords, type PhotoRow } from '../db/photos';
import { namedSpecies } from '../db/speciesNames';

export async function ingestPhotoRoute(c: Context<{ Bindings: Env }>) {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const parsed = ingestPhotoSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: z.flattenError(parsed.error) }, 400);
  }
  const p = parsed.data;
  // A phone token writes only iPhone photos: a `ph://` path, which no server reads from disk, and no Drive id.
  const phone = isPhoneCaller(c);
  if (phone && (p.source !== 'iphone' || !p.path?.startsWith('ph://') || p.driveFileId !== undefined)) {
    return c.json({ error: 'a phone token sends only iphone photos with a ph:// path' }, 400);
  }
  // The virtual Favourites album owns this name, so no real album may use it.
  if (isFavouritesAlbum(p.album)) return c.json({ error: 'album name is reserved' }, 400);
  // An album owned by another user is not this owner's to write into (one point lookup, ingest only).
  let needsStamp = false;
  if (p.album) {
    const a = await c.env.DB.prepare('SELECT owner_email FROM albums WHERE name = ?').bind(p.album).first<{ owner_email: string | null }>();
    if (a?.owner_email && a.owner_email !== p.ownerEmail) {
      return c.json({ error: 'album is owned by another user' }, 409);
    }
    needsStamp = !a?.owner_email;
  }
  // A re-index must not undo the owner's edits, so index their versions when set.
  const edits = await c.env.DB.prepare(
    'SELECT source, user_caption, user_subjects, user_species, user_tags, short_caption, subjects, tags, species, species_model FROM photos WHERE id = ?'
  )
    .bind(p.id)
    .first<PhotoRow>();
  // No overwrite of a photo from another source (same read, no extra query).
  if (phone && edits && edits.source !== 'iphone') {
    return c.json({ error: 'photo belongs to another source' }, 409);
  }
  const eff = edits ? effectiveText({ ...edits, subjects: JSON.stringify(p.subjects), tags: JSON.stringify(p.tags), short_caption: p.shortCaption ?? null }) : null;
  // Species the agent sent now replace the stored ones; none sent keeps them (a re-index without the species model must not erase them).
  const species: unknown[] = p.species ? namedSpecies(p.species) : edits?.species ? JSON.parse(edits.species) : [];
  const speciesModel = p.speciesModel ?? edits?.species_model ?? null;
  const speciesIndexed = speciesWords(
    edits?.user_species != null ? effectiveSpecies({ species: JSON.stringify(species), user_species: edits.user_species }) : species,
    edits?.user_subjects
  );
  const searchText = buildSearchText(
    eff ? { ...p, subjects: eff.subjects, tags: eff.tags, shortCaption: eff.shortCaption ?? undefined, species: speciesIndexed } : { ...p, species: speciesIndexed }
  );
  const searchPrimary = buildPrimaryText({
    species: speciesIndexed,
    subjects: eff?.subjects ?? p.subjects,
    tags: eff?.tags ?? p.tags,
    colors: p.colors,
    shortCaption: (eff ? eff.shortCaption : p.shortCaption) ?? undefined,
  });
  const now = new Date().toISOString();

  try {
    const upsert = c.env.DB.prepare(
      `INSERT INTO photos (
         id, content_hash, source, path, drive_file_id, filename, date_time,
         width, height, format, file_size, subjects, colors, patterns, tags,
         season, environment, album, description, suggested_caption,
         suggested_hashtags, model_provider, model_name, search_text, search_primary, last_indexed,
         camera_make, camera_model, lens_model, focal_length, f_number,
         exposure_time, iso, latitude, longitude, has_watermark,
         aesthetic_score, short_caption, species, species_model, place
       ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         content_hash = excluded.content_hash,
         source = excluded.source,
         path = excluded.path,
         drive_file_id = excluded.drive_file_id,
         filename = excluded.filename,
         date_time = excluded.date_time,
         width = excluded.width,
         height = excluded.height,
         format = excluded.format,
         file_size = excluded.file_size,
         subjects = excluded.subjects,
         colors = excluded.colors,
         patterns = excluded.patterns,
         tags = excluded.tags,
         season = excluded.season,
         environment = excluded.environment,
         album = excluded.album,
         description = excluded.description,
         suggested_caption = excluded.suggested_caption,
         suggested_hashtags = excluded.suggested_hashtags,
         model_provider = excluded.model_provider,
         model_name = excluded.model_name,
         search_text = excluded.search_text,
         search_primary = excluded.search_primary,
         last_indexed = excluded.last_indexed,
         camera_make = excluded.camera_make,
         camera_model = excluded.camera_model,
         lens_model = excluded.lens_model,
         focal_length = excluded.focal_length,
         f_number = excluded.f_number,
         exposure_time = excluded.exposure_time,
         iso = excluded.iso,
         latitude = excluded.latitude,
         longitude = excluded.longitude,
         has_watermark = excluded.has_watermark,
         aesthetic_score = excluded.aesthetic_score,
         short_caption = excluded.short_caption,
         species = excluded.species,
         species_model = excluded.species_model,
         place = CASE
           WHEN excluded.place IS NOT NULL THEN excluded.place
           WHEN photos.latitude IS excluded.latitude AND photos.longitude IS excluded.longitude THEN photos.place
         END`
    )
      .bind(
        p.id, p.contentHash, p.source, p.path ?? null, p.driveFileId ?? null, p.filename,
        p.dateTime ? cameraTime(p.dateTime) : null, p.width ?? null, p.height ?? null, p.format ?? null, p.fileSize ?? null,
        JSON.stringify(p.subjects), JSON.stringify(p.colors), JSON.stringify(p.patterns), JSON.stringify(p.tags),
        p.season ?? null, p.environment ?? null, p.album ?? null, p.description,
        p.suggestedCaption, JSON.stringify(p.suggestedHashtags), p.modelProvider, p.modelName,
        searchText, searchPrimary, now,
        p.cameraMake ?? null, p.cameraModel ?? null, p.lensModel ?? null,
        p.focalLength ?? null, p.fNumber ?? null, p.exposureTime ?? null,
        p.iso ?? null, p.latitude ?? null, p.longitude ?? null,
        p.hasWatermark === undefined ? null : p.hasWatermark ? 1 : 0,
        p.aestheticScore ?? null,
        p.shortCaption ?? null,
        JSON.stringify(species), speciesModel, p.place ?? null
      );
    // Colors sent replace the stored ones in the same transaction (3 more statements); none sent keeps them.
    if (p.palette) await c.env.DB.batch([upsert, ...replacePalettesStatements(c.env.DB, p.palette.version, [{ photoId: p.id, colors: p.palette.colors }])]);
    else await upsert.run();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('UNIQUE constraint failed') && message.includes('content_hash')) {
      return c.json({ error: 'content_hash already exists for a different id' }, 409);
    }
    throw err;
  }

  // The albums row exists now (trigger). First photo(s) of an album stamp its owner: one single-row write.
  if (needsStamp && p.album) {
    const stamped = await c.env.DB.prepare('UPDATE albums SET owner_email = ? WHERE name = ? AND owner_email IS NULL').bind(p.ownerEmail, p.album).run();
    if (!stamped.meta.changes) {
      // Lost a race: another owner stamped the album between the check and now. Undo a photo this call created.
      const a = await c.env.DB.prepare('SELECT owner_email FROM albums WHERE name = ?').bind(p.album).first<{ owner_email: string | null }>();
      if (a?.owner_email && a.owner_email !== p.ownerEmail) {
        if (!edits) {
          await c.env.DB.batch([
            c.env.DB.prepare('DELETE FROM photo_colors WHERE photo_id = ?').bind(p.id),
            c.env.DB.prepare('DELETE FROM photos WHERE id = ?').bind(p.id),
          ]);
        }
        return c.json({ error: 'album is owned by another user' }, 409);
      }
    }
  }

  return c.json({ id: p.id }, 201);
}
