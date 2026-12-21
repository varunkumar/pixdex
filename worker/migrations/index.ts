import { ALBUMS_SCHEMA_STATEMENTS, ALBUMS_TRIGGER_STATEMENTS } from './albums';

// Migration SQL statements exported for both CLI and test usage
// Single source of truth to avoid duplication

export const PHOTOS_MIGRATION_SQL = `CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL,
  path TEXT,
  drive_file_id TEXT,
  filename TEXT NOT NULL,
  date_time TEXT,
  width INTEGER,
  height INTEGER,
  format TEXT,
  file_size INTEGER,
  subjects TEXT NOT NULL DEFAULT '[]',
  colors TEXT NOT NULL DEFAULT '[]',
  patterns TEXT NOT NULL DEFAULT '[]',
  tags TEXT NOT NULL DEFAULT '[]',
  season TEXT,
  environment TEXT,
  album TEXT,
  description TEXT NOT NULL DEFAULT '',
  suggested_caption TEXT NOT NULL DEFAULT '',
  suggested_hashtags TEXT NOT NULL DEFAULT '[]',
  model_provider TEXT NOT NULL,
  model_name TEXT NOT NULL,
  search_text TEXT NOT NULL DEFAULT '',
  last_indexed TEXT NOT NULL,
  instagram_suggested TEXT
);

CREATE INDEX IF NOT EXISTS idx_photos_album ON photos(album);
CREATE INDEX IF NOT EXISTS idx_photos_date_time ON photos(date_time);

CREATE VIRTUAL TABLE IF NOT EXISTS photos_fts USING fts5(
  search_text,
  content = 'photos',
  content_rowid = 'rowid',
  tokenize = 'porter unicode61'
);

CREATE TRIGGER IF NOT EXISTS photos_ai AFTER INSERT ON photos BEGIN
  INSERT INTO photos_fts(rowid, search_text) VALUES (new.rowid, new.search_text);
END;

CREATE TRIGGER IF NOT EXISTS photos_ad AFTER DELETE ON photos BEGIN
  INSERT INTO photos_fts(photos_fts, rowid, search_text) VALUES ('delete', old.rowid, old.search_text);
END;

CREATE TRIGGER IF NOT EXISTS photos_au AFTER UPDATE ON photos BEGIN
  INSERT INTO photos_fts(photos_fts, rowid, search_text) VALUES ('delete', old.rowid, old.search_text);
  INSERT INTO photos_fts(rowid, search_text) VALUES (new.rowid, new.search_text);
END;`;

// Split statements for test execution - each statement terminated with ;
// Handle CREATE TRIGGER statements which span multiple lines with internal semicolons
const BASE_MIGRATION_STATEMENTS = (() => {
  const statements: string[] = [];
  let current = '';
  let inTrigger = false;

  const lines = PHOTOS_MIGRATION_SQL.split('\n');
  for (const line of lines) {
    if (line.trim().startsWith('CREATE TRIGGER')) {
      inTrigger = true;
    }

    current += line + '\n';

    if (inTrigger && line.trim() === 'END;') {
      statements.push(current.trim());
      current = '';
      inTrigger = false;
    } else if (!inTrigger && line.trim().endsWith(';') && line.trim() !== '') {
      statements.push(current.trim());
      current = '';
    }
  }

  return statements.filter((stmt) => stmt.length > 0);
})();

// Mirrors 0002_exif_fields.sql (same single-source-for-tests rationale as above).
export const EXIF_MIGRATION_STATEMENTS = [
  'ALTER TABLE photos ADD COLUMN camera_make TEXT;',
  'ALTER TABLE photos ADD COLUMN camera_model TEXT;',
  'ALTER TABLE photos ADD COLUMN lens_model TEXT;',
  'ALTER TABLE photos ADD COLUMN focal_length REAL;',
  'ALTER TABLE photos ADD COLUMN f_number REAL;',
  'ALTER TABLE photos ADD COLUMN exposure_time REAL;',
  'ALTER TABLE photos ADD COLUMN iso INTEGER;',
  'ALTER TABLE photos ADD COLUMN latitude REAL;',
  'ALTER TABLE photos ADD COLUMN longitude REAL;',
  // Mirrors 0004_has_watermark.sql.
  'ALTER TABLE photos ADD COLUMN has_watermark INTEGER;',
  // Mirrors 0005_rating_fields.sql.
  'ALTER TABLE photos ADD COLUMN aesthetic_score REAL;',
  'ALTER TABLE photos ADD COLUMN short_caption TEXT;',
  // Mirrors 0006_album_covers.sql.
  'CREATE TABLE IF NOT EXISTS album_covers (album TEXT PRIMARY KEY, photo_id TEXT NOT NULL);',
  // Mirrors 0007_user_overrides.sql.
  'ALTER TABLE photos ADD COLUMN user_rating INTEGER;',
  'ALTER TABLE photos ADD COLUMN user_caption TEXT;',
  'ALTER TABLE photos ADD COLUMN user_subjects TEXT;',
  'ALTER TABLE photos ADD COLUMN user_tags TEXT;',
  // Mirrors 0008_search_weighting.sql (schema part; the test DB starts empty so no backfill).
  'DROP TRIGGER IF EXISTS photos_ai;',
  'DROP TRIGGER IF EXISTS photos_ad;',
  'DROP TRIGGER IF EXISTS photos_au;',
  'DROP TABLE IF EXISTS photos_fts;',
  "ALTER TABLE photos ADD COLUMN search_primary TEXT NOT NULL DEFAULT '';",
  `CREATE VIRTUAL TABLE photos_fts USING fts5(
  search_text,
  search_primary,
  content = 'photos',
  content_rowid = 'rowid',
  tokenize = 'porter unicode61'
);`,
  `CREATE TRIGGER photos_ai AFTER INSERT ON photos BEGIN
  INSERT INTO photos_fts(rowid, search_text, search_primary) VALUES (new.rowid, new.search_text, new.search_primary);
END;`,
  `CREATE TRIGGER photos_ad AFTER DELETE ON photos BEGIN
  INSERT INTO photos_fts(photos_fts, rowid, search_text, search_primary) VALUES ('delete', old.rowid, old.search_text, old.search_primary);
END;`,
  `CREATE TRIGGER photos_au AFTER UPDATE ON photos BEGIN
  INSERT INTO photos_fts(photos_fts, rowid, search_text, search_primary) VALUES ('delete', old.rowid, old.search_text, old.search_primary);
  INSERT INTO photos_fts(rowid, search_text, search_primary) VALUES (new.rowid, new.search_text, new.search_primary);
END;`,
  // Mirrors 0009_people.sql.
  `CREATE TABLE IF NOT EXISTS persons (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);`,
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_persons_name_lower ON persons (lower(name));',
  `CREATE TABLE IF NOT EXISTS faces (
  id TEXT PRIMARY KEY,
  photo_id TEXT NOT NULL,
  bbox_x REAL NOT NULL,
  bbox_y REAL NOT NULL,
  bbox_w REAL NOT NULL,
  bbox_h REAL NOT NULL,
  det_score REAL NOT NULL,
  embedding BLOB NOT NULL,
  embedding_model TEXT NOT NULL,
  person_id TEXT,
  assign_status TEXT NOT NULL DEFAULT 'unassigned'
    CHECK (assign_status IN ('unassigned', 'auto', 'confirmed')),
  match_score REAL,
  created_at TEXT NOT NULL
);`,
  'CREATE INDEX IF NOT EXISTS idx_faces_photo_id ON faces (photo_id);',
  'CREATE INDEX IF NOT EXISTS idx_faces_person_id ON faces (person_id);',
  'CREATE INDEX IF NOT EXISTS idx_faces_assign_status ON faces (assign_status);',
  `CREATE TABLE IF NOT EXISTS face_rejections (
  face_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  PRIMARY KEY (face_id, person_id)
);`,
  'ALTER TABLE photos ADD COLUMN faces_scanned_model TEXT;',
  // Mirrors 0010_faces_person_status_created_idx.sql.
  'CREATE INDEX IF NOT EXISTS idx_faces_person_status_created ON faces (person_id, assign_status, created_at);',
  // Mirrors 0011_person_cover.sql.
  'ALTER TABLE persons ADD COLUMN cover_face_id TEXT;',
  // Mirrors 0012_face_crop.sql.
  'ALTER TABLE faces ADD COLUMN crop_key TEXT;',
  // Mirrors 0013_photos_album_idx.sql (a no-op: 0001 already created idx_photos_album).
  'CREATE INDEX IF NOT EXISTS idx_photos_album ON photos (album, date_time, last_indexed, user_rating, aesthetic_score, id, content_hash);',
  // Mirrors 0014_photos_album_cover_idx.sql.
  'CREATE INDEX IF NOT EXISTS idx_photos_album_cover ON photos (album, date_time, last_indexed, user_rating, aesthetic_score, id, content_hash);',
  // Mirrors 0015_albums.sql (generated from albums.ts; the test database starts empty, so no backfill).
  ...ALBUMS_SCHEMA_STATEMENTS,
  "INSERT OR REPLACE INTO counters (name, n) VALUES ('photos', 0);",
  ...ALBUMS_TRIGGER_STATEMENTS,
  // Mirrors 0016_album_shares.sql. Owner-edited, so the albums.ts upsert never names them.
  'ALTER TABLE albums ADD COLUMN owner_email TEXT;',
  'ALTER TABLE albums ADD COLUMN shared_with TEXT;',
  'CREATE INDEX IF NOT EXISTS idx_albums_owner_email ON albums (owner_email) WHERE owner_email IS NOT NULL;',
  `CREATE TRIGGER IF NOT EXISTS albums_emails_lower_bi BEFORE INSERT ON albums
WHEN (new.owner_email IS NOT NULL AND new.owner_email <> lower(new.owner_email)) OR (new.shared_with IS NOT NULL AND new.shared_with <> lower(new.shared_with))
BEGIN SELECT RAISE(ABORT, 'emails on albums must be lowercase'); END;`,
  `CREATE TRIGGER IF NOT EXISTS albums_emails_lower_bu BEFORE UPDATE OF owner_email, shared_with ON albums
WHEN (new.owner_email IS NOT NULL AND new.owner_email <> lower(new.owner_email)) OR (new.shared_with IS NOT NULL AND new.shared_with <> lower(new.shared_with))
BEGIN SELECT RAISE(ABORT, 'emails on albums must be lowercase'); END;`,
  'ALTER TABLE persons ADD COLUMN owner_email TEXT;',
  'DROP INDEX IF EXISTS idx_persons_name_lower;',
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_persons_owner_name_lower ON persons (owner_email, lower(name));',
  `CREATE TRIGGER IF NOT EXISTS persons_owner_lower_bi BEFORE INSERT ON persons
WHEN new.owner_email IS NOT NULL AND new.owner_email <> lower(new.owner_email)
BEGIN SELECT RAISE(ABORT, 'emails on persons must be lowercase'); END;`,
  `CREATE TRIGGER IF NOT EXISTS persons_owner_lower_bu BEFORE UPDATE OF owner_email ON persons
WHEN new.owner_email IS NOT NULL AND new.owner_email <> lower(new.owner_email)
BEGIN SELECT RAISE(ABORT, 'emails on persons must be lowercase'); END;`,
  // Mirrors 0017_person_labels.sql.
  `CREATE TABLE IF NOT EXISTS person_labels (
  viewer_email TEXT NOT NULL,
  person_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (viewer_email, person_id)
);`,
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_person_labels_viewer_name_lower ON person_labels (viewer_email, lower(name));',
  'CREATE INDEX IF NOT EXISTS idx_person_labels_person ON person_labels(person_id);',
  `CREATE TRIGGER IF NOT EXISTS person_labels_email_lower_bi BEFORE INSERT ON person_labels
WHEN new.viewer_email <> lower(new.viewer_email)
BEGIN SELECT RAISE(ABORT, 'emails on person_labels must be lowercase'); END;`,
  `CREATE TRIGGER IF NOT EXISTS person_labels_email_lower_bu BEFORE UPDATE OF viewer_email ON person_labels
WHEN new.viewer_email <> lower(new.viewer_email)
BEGIN SELECT RAISE(ABORT, 'emails on person_labels must be lowercase'); END;`,
  `CREATE TRIGGER IF NOT EXISTS persons_labels_ad AFTER DELETE ON persons
BEGIN DELETE FROM person_labels WHERE person_id = old.id; END;`,
  // Mirrors 0018_known_people.sql.
  `CREATE TABLE IF NOT EXISTS known_people (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  aliases TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);`,
  'ALTER TABLE faces ADD COLUMN known_id TEXT;',
  'ALTER TABLE faces ADD COLUMN known_score REAL;',
  'CREATE INDEX IF NOT EXISTS idx_faces_known_photo ON faces (known_id, photo_id) WHERE known_id IS NOT NULL;',
  // Mirrors 0019_access_requests.sql.
  `CREATE TABLE IF NOT EXISTS access_requests (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied','revoked')),
  created_at TEXT NOT NULL,
  decided_at TEXT
);`,
  'CREATE INDEX IF NOT EXISTS idx_access_requests_status_created ON access_requests (status, created_at);',
  `CREATE TRIGGER IF NOT EXISTS access_requests_email_lower_bi BEFORE INSERT ON access_requests
WHEN new.email <> lower(new.email)
BEGIN SELECT RAISE(ABORT, 'emails on access_requests must be lowercase'); END;`,
  `CREATE TRIGGER IF NOT EXISTS access_requests_email_lower_bu BEFORE UPDATE OF email ON access_requests
WHEN new.email <> lower(new.email)
BEGIN SELECT RAISE(ABORT, 'emails on access_requests must be lowercase'); END;`,
  // Mirrors 0020_species.sql.
  "ALTER TABLE photos ADD COLUMN species TEXT NOT NULL DEFAULT '[]';",
  'ALTER TABLE photos ADD COLUMN species_model TEXT;',
  // Mirrors 0021_face_ignore.sql.
  'ALTER TABLE faces ADD COLUMN ignored_at TEXT;',
  'CREATE INDEX IF NOT EXISTS idx_faces_ignored ON faces (ignored_at) WHERE ignored_at IS NOT NULL;',
  'CREATE INDEX IF NOT EXISTS idx_faces_open_status ON faces (assign_status) WHERE ignored_at IS NULL;',
  'CREATE INDEX IF NOT EXISTS idx_faces_known_shown ON faces (known_id, photo_id, ignored_at) WHERE known_id IS NOT NULL AND ignored_at IS NULL;',
  // Mirrors 0022_album_framing.sql. Owner-edited, so the albums.ts upsert never names it.
  'ALTER TABLE albums ADD COLUMN cover_framing TEXT;',
  // Mirrors 0023_person_references.sql (its backfill is PERSON_REFERENCES_BACKFILL_SQL).
  'CREATE TABLE IF NOT EXISTS person_references (person_id TEXT NOT NULL, face_id TEXT NOT NULL, PRIMARY KEY (person_id, face_id)) WITHOUT ROWID;',
  'CREATE INDEX IF NOT EXISTS idx_person_references_face ON person_references (face_id);',
  // Mirrors 0025_photo_place.sql.
  'ALTER TABLE photos ADD COLUMN place TEXT;',
  // Mirrors 0024_insights_cache.sql.
  'CREATE TABLE IF NOT EXISTS insights_cache (email TEXT NOT NULL, topic TEXT NOT NULL, day TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL, computed_at TEXT NOT NULL, PRIMARY KEY (email, topic)) WITHOUT ROWID;',
  // Mirrors 0027_album_order.sql.
  'CREATE INDEX IF NOT EXISTS idx_photos_album_order ON photos(album, date_time, id, content_hash) WHERE content_hash > \'\';',
  // Mirrors 0028_favorites.sql.
  'CREATE TABLE IF NOT EXISTS favorites (user_email TEXT NOT NULL, photo_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (user_email, photo_id)) WITHOUT ROWID;',
  'CREATE TABLE IF NOT EXISTS favorite_prefs (user_email TEXT PRIMARY KEY, cover_photo_id TEXT, cover_framing TEXT) WITHOUT ROWID;',
  // Mirrors 0029_photo_colors.sql.
  'CREATE TABLE IF NOT EXISTS photo_colors (photo_id TEXT NOT NULL, color TEXT NOT NULL, hex TEXT NOT NULL, share INTEGER NOT NULL, PRIMARY KEY (photo_id, color)) WITHOUT ROWID;',
  'CREATE INDEX IF NOT EXISTS idx_photo_colors_color_share ON photo_colors (color, share);',
  'ALTER TABLE photos ADD COLUMN palette_version INTEGER;',
  // Mirrors 0030_journeys.sql.
  'ALTER TABLE albums ADD COLUMN place TEXT;',
  'CREATE TABLE IF NOT EXISTS journeys (id TEXT PRIMARY KEY, owner_email TEXT NOT NULL, title TEXT NOT NULL, albums TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);',
  'CREATE INDEX IF NOT EXISTS idx_journeys_owner ON journeys (owner_email, updated_at DESC);',
  // Mirrors 0031_photos_gps_idx.sql.
  'CREATE INDEX IF NOT EXISTS idx_photos_gps_album ON photos (album, latitude, longitude) WHERE latitude IS NOT NULL AND longitude IS NOT NULL AND NOT (latitude = 0 AND longitude = 0);',
  // Mirrors 0032_wildlife.sql.
  "CREATE INDEX IF NOT EXISTS idx_wildlife ON photos(album, id) WHERE content_hash > '' AND CASE WHEN json_valid(species) THEN json_array_length(species) = 1 AND json_extract(species, '$[0].score') >= 0.9 ELSE 0 END;",
  // Mirrors 0033_species.sql.
  `ALTER TABLE photos ADD COLUMN user_species TEXT;`,
  `CREATE TABLE IF NOT EXISTS species_photos ( photo_id TEXT NOT NULL, scientific TEXT NOT NULL, common TEXT NOT NULL, score REAL NOT NULL );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_species_photos_photo ON species_photos (photo_id, scientific);`,
  `CREATE INDEX IF NOT EXISTS idx_species_photos ON species_photos (scientific, photo_id);`,
  `CREATE TABLE IF NOT EXISTS species_covers ( user_email TEXT NOT NULL, scientific TEXT NOT NULL, photo_id TEXT NOT NULL, PRIMARY KEY (user_email, scientific) ) WITHOUT ROWID;`,
  `INSERT OR IGNORE INTO species_photos (photo_id, scientific, common, score) SELECT photos.id, json_extract(value, '$.scientific'), COALESCE(json_extract(value, '$.common'), json_extract(value, '$.scientific')), CASE WHEN photos.user_species IS NOT NULL THEN 1 ELSE COALESCE(json_extract(value, '$.score'), 0) END FROM photos, json_each(CASE WHEN photos.user_species IS NOT NULL AND json_valid(photos.user_species) THEN photos.user_species WHEN json_valid(photos.species) THEN photos.species ELSE '[]' END) WHERE type = 'object' AND json_extract(value, '$.scientific') IS NOT NULL;`,
  `CREATE TRIGGER IF NOT EXISTS species_photos_insert AFTER INSERT ON photos BEGIN INSERT OR IGNORE INTO species_photos (photo_id, scientific, common, score) SELECT new.id, json_extract(value, '$.scientific'), COALESCE(json_extract(value, '$.common'), json_extract(value, '$.scientific')), CASE WHEN new.user_species IS NOT NULL THEN 1 ELSE COALESCE(json_extract(value, '$.score'), 0) END FROM json_each(CASE WHEN new.user_species IS NOT NULL AND json_valid(new.user_species) THEN new.user_species WHEN json_valid(new.species) THEN new.species ELSE '[]' END) WHERE type = 'object' AND json_extract(value, '$.scientific') IS NOT NULL; END;`,
  `CREATE TRIGGER IF NOT EXISTS species_photos_update AFTER UPDATE OF species, user_species ON photos BEGIN DELETE FROM species_photos WHERE photo_id = old.id; INSERT OR IGNORE INTO species_photos (photo_id, scientific, common, score) SELECT new.id, json_extract(value, '$.scientific'), COALESCE(json_extract(value, '$.common'), json_extract(value, '$.scientific')), CASE WHEN new.user_species IS NOT NULL THEN 1 ELSE COALESCE(json_extract(value, '$.score'), 0) END FROM json_each(CASE WHEN new.user_species IS NOT NULL AND json_valid(new.user_species) THEN new.user_species WHEN json_valid(new.species) THEN new.species ELSE '[]' END) WHERE type = 'object' AND json_extract(value, '$.scientific') IS NOT NULL; END;`,
  `CREATE TRIGGER IF NOT EXISTS species_photos_delete AFTER DELETE ON photos BEGIN DELETE FROM species_photos WHERE photo_id = old.id; END;`,
  'DROP INDEX IF EXISTS idx_wildlife;',
  // Mirrors 0034_species_cover_framing.sql.
  'ALTER TABLE species_covers ADD COLUMN framing TEXT;',
];

export const PHOTOS_MIGRATION_STATEMENTS = [...BASE_MIGRATION_STATEMENTS, ...EXIF_MIGRATION_STATEMENTS];

// Mirrors the INSERT in 0023_person_references.sql, exported so a test can run it on seeded rows and compare it with
// the Worker's own selection.
export const PERSON_REFERENCES_BACKFILL_SQL = `INSERT OR IGNORE INTO person_references (person_id, face_id)
SELECT person_id, face_id FROM (
  SELECT person_id, face_id, ROW_NUMBER() OVER (PARTITION BY person_id ORDER BY turn, year, rid) AS pick FROM (
    SELECT f.person_id, f.id AS face_id, f.rowid AS rid, COALESCE(substr(ph.date_time, 1, 4), '') AS year,
      ROW_NUMBER() OVER (
        PARTITION BY f.person_id, COALESCE(substr(ph.date_time, 1, 4), '')
        ORDER BY f.bbox_w * f.bbox_h DESC, f.det_score DESC, f.rowid
      ) AS turn
    FROM persons p
    CROSS JOIN faces f ON f.person_id = p.id AND f.assign_status = 'confirmed'
    LEFT JOIN photos ph ON ph.id = f.photo_id
  )
) WHERE pick <= 30`;

// Mirrors the data statements of 0026_camera_local_time.sql, exported so a test can run them on seeded rows. The file
// also drops the albums_photo_au_new trigger around them and creates it again: a uniform shift keeps the order of the
// photos, so only albums.latest_date changes, and one statement writes it. With the trigger, each photo would
// recalculate its album.
export const CAMERA_LOCAL_TIME_STATEMENTS = [
  'DROP TRIGGER IF EXISTS albums_photo_au_new',
  `UPDATE photos SET date_time = strftime('%Y-%m-%dT%H:%M:%S', date_time, '+330 minutes')
WHERE date_time GLOB '????-??-??T??:??:??*Z' AND strftime('%s', date_time) IS NOT NULL`,
  `UPDATE albums SET latest_date = (SELECT MAX(date_time) FROM photos WHERE photos.album = albums.name)
WHERE latest_date GLOB '*Z'`,
  ALBUMS_TRIGGER_STATEMENTS.find((s) => s.includes('albums_photo_au_new'))!,
];

// Mirrors 0003_search_text_fields.sql. Exported so a test can run it against seeded rows;
// it is deliberately not part of PHOTOS_MIGRATION_STATEMENTS (the test DB starts empty).
export const SEARCH_TEXT_BACKFILL_SQL = `UPDATE photos SET search_text = trim(
  search_text
  || ' ' || COALESCE((SELECT group_concat(value, ' ') FROM json_each(photos.colors)), '')
  || ' ' || COALESCE((SELECT group_concat(value, ' ') FROM json_each(photos.patterns)), '')
  || ' ' || COALESCE(season, '')
  || ' ' || COALESCE(camera_make, '')
)`;

// Mirrors the UPDATE in 0008_search_weighting.sql, exported so a test can run it on seeded rows.
export const SEARCH_PRIMARY_BACKFILL_SQL = `UPDATE photos SET search_primary = trim(
  COALESCE((SELECT group_concat(value, ' ') FROM json_each(COALESCE(user_subjects, subjects))), '')
  || ' ' || COALESCE((SELECT group_concat(value, ' ') FROM json_each(COALESCE(user_tags, tags))), '')
  || ' ' || COALESCE((SELECT group_concat(value, ' ') FROM json_each(colors)), '')
  || ' ' || COALESCE(user_caption, short_caption, '')
)`;
