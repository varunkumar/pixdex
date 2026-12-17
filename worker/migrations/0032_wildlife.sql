-- One unambiguous subject per game photo. Keep this predicate in sync with wildlife.ts.
CREATE INDEX IF NOT EXISTS idx_wildlife ON photos(album, id)
WHERE content_hash > '' AND CASE WHEN json_valid(species) THEN json_array_length(species) = 1 AND json_extract(species, '$[0].score') >= 0.9 ELSE 0 END;
