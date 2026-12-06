-- Favourites: one row for each user and photo, and one row for each user for the Favourites album cover.
-- photo_id has no foreign key: every read joins photos and the album scope, so an orphan row has no effect.
CREATE TABLE IF NOT EXISTS favorites (
  user_email TEXT NOT NULL,
  photo_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_email, photo_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS favorite_prefs (
  user_email TEXT PRIMARY KEY,
  cover_photo_id TEXT,
  cover_framing TEXT
) WITHOUT ROWID;
