-- Dominant colors (docs/agents/colors.md). Additive only: one new table, one index, one column on photos.
-- At most 3 rows for each photo; color is the lowercase name (red, blue, ...), share a whole percent (10 to 100).
-- No foreign key (as favorites): every read joins photos and the album scope, so an orphan row has no effect.
-- Only ingest routes write them (POST /ingest/photo, POST /ingest/colors).
CREATE TABLE IF NOT EXISTS photo_colors (
  photo_id TEXT NOT NULL,
  color TEXT NOT NULL,
  hex TEXT NOT NULL,
  share INTEGER NOT NULL,
  PRIMARY KEY (photo_id, color)
) WITHOUT ROWID;
-- Search by color: the IN list and the "most <color> first" order walk this index (it also holds photo_id).
CREATE INDEX IF NOT EXISTS idx_photo_colors_color_share ON photo_colors (color, share);
-- NULL: colors not computed yet (pending for backfill-colors). A number: the method version that wrote them.
ALTER TABLE photos ADD COLUMN palette_version INTEGER;
