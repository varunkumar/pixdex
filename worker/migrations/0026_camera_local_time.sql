-- photos.date_time becomes the date and time of the camera clock (YYYY-MM-DDTHH:MM:SS, no time zone). The old
-- value was that clock read as India time (+05:30) and saved as UTC, so adding 330 minutes gives the clock again.
-- The album trigger is dropped for the update: a uniform shift keeps the order of the photos, so only
-- albums.latest_date changes. The trigger comes back unchanged (worker/migrations/albums.ts).
-- This rewrites every dated row: take a Time Travel bookmark before it runs.

DROP TRIGGER IF EXISTS albums_photo_au_new;

UPDATE photos SET date_time = strftime('%Y-%m-%dT%H:%M:%S', date_time, '+330 minutes')
WHERE date_time GLOB '????-??-??T??:??:??*Z' AND strftime('%s', date_time) IS NOT NULL;

UPDATE albums SET latest_date = (SELECT MAX(date_time) FROM photos WHERE photos.album = albums.name)
WHERE latest_date GLOB '*Z';

CREATE TRIGGER IF NOT EXISTS albums_photo_au_new AFTER UPDATE OF album, date_time, last_indexed, user_rating, aesthetic_score ON photos
WHEN new.album IS NOT NULL AND (old.album IS NOT new.album OR old.date_time IS NOT new.date_time OR old.last_indexed IS NOT new.last_indexed OR old.user_rating IS NOT new.user_rating OR old.aesthetic_score IS NOT new.aesthetic_score) BEGIN
  INSERT INTO albums (name, photo_count, latest_date, newest_indexed, avg_score, cover_photo_id, content_hash)
SELECT g.album, g.cnt, g.newest_date, g.newest_indexed, g.avg_score, g.cover_id,
       (SELECT content_hash FROM photos WHERE id = g.cover_id)
FROM (
  SELECT album, COUNT(*) AS cnt, MAX(date_time) AS newest_date, MAX(last_indexed) AS newest_indexed,
         AVG((CASE WHEN user_rating IS NULL THEN aesthetic_score
  ELSE 0.7 * user_rating * 2 + 0.30000000000000004 * COALESCE(aesthetic_score, user_rating * 2) END)) AS avg_score,
         COALESCE(
           (SELECT c.photo_id FROM album_covers c
             WHERE c.album = photos.album AND EXISTS (SELECT 1 FROM photos p WHERE p.id = c.photo_id AND p.album = c.album)),
           (SELECT id FROM photos p WHERE p.album = photos.album AND p.date_time IS NOT NULL
             ORDER BY p.date_time DESC, p.last_indexed DESC LIMIT 1),
           (SELECT id FROM photos p WHERE p.album = photos.album AND p.date_time IS NULL
             ORDER BY p.last_indexed DESC LIMIT 1)
         ) AS cover_id
  FROM photos WHERE album = new.album GROUP BY album
) g WHERE true
ON CONFLICT(name) DO UPDATE SET
  photo_count = excluded.photo_count, latest_date = excluded.latest_date, newest_indexed = excluded.newest_indexed,
  avg_score = excluded.avg_score, cover_photo_id = excluded.cover_photo_id, content_hash = excluded.content_hash;
  DELETE FROM albums WHERE name = new.album AND NOT EXISTS (SELECT 1 FROM photos WHERE album = new.album);
END;
