-- Photo map (docs/agents/map.md). Additive only: one partial index.
-- It holds only the photos with GPS. The WHERE terms must stay the same as WITH_GPS_SQL (src/db/photoFilters.ts),
-- else SQLite does not use the index. hasGps in /albums/contents then reads no photo rows, and /map/points reads
-- only the GPS photos of each visible album. latitude and longitude make hasGps a covering read. Ingest writes it
-- only for photos that have GPS.
CREATE INDEX IF NOT EXISTS idx_photos_gps_album ON photos (album, latitude, longitude)
  WHERE latitude IS NOT NULL AND longitude IS NOT NULL AND NOT (latitude = 0 AND longitude = 0);
