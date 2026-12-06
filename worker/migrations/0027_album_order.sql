-- The carousel reads one album in date order, page by page, with no sort.
-- The index is partial on purpose: SQLite can use it only for a query that states the same condition. Without it,
-- the planner moves other album queries from their covering index to this one.
CREATE INDEX IF NOT EXISTS idx_photos_album_order ON photos(album, date_time, id, content_hash)
  WHERE content_hash > '';
