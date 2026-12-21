-- species_covers.framing: how the viewer's cover sits in its square frame, JSON {x, y, zoom}.
-- NULL is the centre at 1x. It belongs to the row's photo_id, so a new cover clears it.
-- Only PUT /species/:name/cover/framing writes it. Additive only.
ALTER TABLE species_covers ADD COLUMN framing TEXT;
