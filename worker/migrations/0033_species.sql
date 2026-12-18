-- Species page and species override. Additive only.
-- photos.user_species: the owner's species. NULL means no override. '[]' means "Not an animal".
-- Otherwise a JSON array of {common, scientific}. The agent and ingest never write it.
ALTER TABLE photos ADD COLUMN user_species TEXT;

-- species_photos: one row for each effective species of a photo (user_species wins over species, with score 1).
-- Only the triggers below write it. Route code never does.
CREATE TABLE IF NOT EXISTS species_photos (
  photo_id TEXT NOT NULL,
  scientific TEXT NOT NULL,
  common TEXT NOT NULL,
  score REAL NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_species_photos_photo ON species_photos (photo_id, scientific);
CREATE INDEX IF NOT EXISTS idx_species_photos ON species_photos (scientific, photo_id);

-- species_covers: the cover that one viewer picked for a species (a display preference, so it has no owner check).
CREATE TABLE IF NOT EXISTS species_covers (
  user_email TEXT NOT NULL,
  scientific TEXT NOT NULL,
  photo_id TEXT NOT NULL,
  PRIMARY KEY (user_email, scientific)
) WITHOUT ROWID;

INSERT OR IGNORE INTO species_photos (photo_id, scientific, common, score)
SELECT photos.id, json_extract(value, '$.scientific'), COALESCE(json_extract(value, '$.common'), json_extract(value, '$.scientific')),
       CASE WHEN photos.user_species IS NOT NULL THEN 1 ELSE COALESCE(json_extract(value, '$.score'), 0) END
FROM photos, json_each(CASE WHEN photos.user_species IS NOT NULL AND json_valid(photos.user_species) THEN photos.user_species WHEN json_valid(photos.species) THEN photos.species ELSE '[]' END)
WHERE type = 'object' AND json_extract(value, '$.scientific') IS NOT NULL;

CREATE TRIGGER IF NOT EXISTS species_photos_insert AFTER INSERT ON photos
BEGIN
  INSERT OR IGNORE INTO species_photos (photo_id, scientific, common, score)
  SELECT new.id, json_extract(value, '$.scientific'), COALESCE(json_extract(value, '$.common'), json_extract(value, '$.scientific')),
         CASE WHEN new.user_species IS NOT NULL THEN 1 ELSE COALESCE(json_extract(value, '$.score'), 0) END
  FROM json_each(CASE WHEN new.user_species IS NOT NULL AND json_valid(new.user_species) THEN new.user_species WHEN json_valid(new.species) THEN new.species ELSE '[]' END)
  WHERE type = 'object' AND json_extract(value, '$.scientific') IS NOT NULL;
END;

CREATE TRIGGER IF NOT EXISTS species_photos_update AFTER UPDATE OF species, user_species ON photos
BEGIN
  DELETE FROM species_photos WHERE photo_id = old.id;
  INSERT OR IGNORE INTO species_photos (photo_id, scientific, common, score)
  SELECT new.id, json_extract(value, '$.scientific'), COALESCE(json_extract(value, '$.common'), json_extract(value, '$.scientific')),
         CASE WHEN new.user_species IS NOT NULL THEN 1 ELSE COALESCE(json_extract(value, '$.score'), 0) END
  FROM json_each(CASE WHEN new.user_species IS NOT NULL AND json_valid(new.user_species) THEN new.user_species WHEN json_valid(new.species) THEN new.species ELSE '[]' END)
  WHERE type = 'object' AND json_extract(value, '$.scientific') IS NOT NULL;
END;

CREATE TRIGGER IF NOT EXISTS species_photos_delete AFTER DELETE ON photos
BEGIN
  DELETE FROM species_photos WHERE photo_id = old.id;
END;

-- The old Wildlife page paged photos through this partial index. The page is gone (species_photos replaces it).
DROP INDEX IF EXISTS idx_wildlife;
