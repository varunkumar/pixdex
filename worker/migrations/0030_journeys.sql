-- Album journeys. Additive only.
-- albums.place (owner-edited): JSON {name, lat, lon}, the place of an album with no GPS. The albums triggers (0015)
-- never name it, so a refresh keeps it. Only PUT /albums/place writes it.
ALTER TABLE albums ADD COLUMN place TEXT;
-- One saved journey of a user (creator only). data is JSON (stops, picks, legs with routes, look), at most 256 kB.
CREATE TABLE IF NOT EXISTS journeys (id TEXT PRIMARY KEY, owner_email TEXT NOT NULL, title TEXT NOT NULL, albums TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_journeys_owner ON journeys (owner_email, updated_at DESC);
