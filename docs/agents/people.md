# People and faces

Read this note before you change people, faces, names, ignore or covers. For matching and auto-match review, read
[matching](matching.md) also.

## Parts

| Area | Files and routes |
|---|---|
| Routes | `worker/src/routes/people.ts`; queries `worker/src/db/faces.ts`; matching `worker/src/people/` |
| Pages | `/people` (people and unnamed groups), `/people/:id`, photo page People card |
| Components | `People`, `PersonPage`, `PhotoFaces`, `FaceTile`, `IgnoredFaces.tsx`, `services/faces.ts` |
| Agent | face scan and crops, see [indexing](indexing.md); `FACE_SIDECAR_URL` |

## Rules

- People are per owner (`persons.owner_email`). A name is unique for each owner, in any case.
- Only the owner renames, deletes, sets a cover, assigns or matches (404 not visible, 403 not theirs).
- Face assign, reject, unassign and add need the face's album to be the caller's, and a named person of theirs.
- Person names are private. Resolve them only with `PERSON_NAME_SQL`. Never select `p.name` raw.
- Search and timeline filter by person id, never by name.
- `faces.person_id`, `assign_status` and `ignored_at` are owner and Worker decisions.
- Agent and ingest bodies never set them. Unknown keys are dropped.
- The Worker writes only `auto`. `confirmed` comes from the owner.
- New face queries that group, match or show faces must skip ignored faces.
- Do not change the face indexes, `INDEXED BY` or `+ignored_at` without measurements.

## Behaviour

### Data

| Item | Migration | Contents |
|---|---|---|
| `persons`, `faces`, `face_rejections` | `0009` | Embedding BLOB, `person_id`, `assign_status`, `match_score` |
| `photos.faces_scanned_model` | `0009` | Model of the last face scan |
| `persons.cover_face_id` | `0011` | Owner's cover pick |
| `faces.crop_key` | `0012` | R2 key of the crop |
| `person_labels` | `0017` | A viewer's own name for a person |
| `faces.ignored_at` | `0021` | NULL means not ignored |

- `assign_status` is `unassigned`, `auto` or `confirmed`. `face_rejections` keeps "Not X" pairs for ever.
- A rescan replaces only `unassigned` and `auto` faces, and carries rejections over by box overlap.
- A box is in the raw (EXIF-unrotated) frame of the thumbnail. The agent maps boxes back through the orientation.
- "Remove name" only unassigns. The face can match again. "Not X" records a rejection.
- Matching ignores `faces.embedding_model`. After a model change, scan and confirm the faces again.

### Face crops

- `POST /ingest/faces` returns `faceIds`. A kept confirmed face keeps its id. At most 10 faces for each request.
- The agent keeps the 10 largest faces. The iPhone app sends its own crops from the original.
- Then it sends each crop (192 px square JPEG) to `PUT /ingest/faces/:faceId/crop`, one request for each face.
- One request for each face, because base64 decode in ingest passed the CPU limit (HTTP 503).
- The crop is in R2 at `faces/<faceId>.jpg`. `GET /faces/:id/crop` serves it. The proxy caches it for 1 day.
- A rescan deletes the crops of replaced faces. `backfill-faces --recrop` scans photos with a missing crop.

### Names and labels

- A caller who does not own a person gets their label or `null` in each response, also in sorts.
- The UI shows "Unnamed person". `PERSON_NAME_SQL` runs the label probe only for people that the caller does not own.
- `PUT` and `DELETE /people/:id/label`, body `{ name }` (1 to 80 characters): 404 invisible, 400 owner, 409 clash.
- A label is unique among the viewer's labels only. It never changes matching or access.
- A trigger deletes labels when a person is deleted.

### Lists

- `GET /people` lists the caller's people, and others with a confirmed or auto face in a visible photo (`canEdit`).
- `GET /people/groups` returns unassigned faces in albums that the caller owns, grouped by `clusterFaces`.
- Matching and groups never cross owners.

### Cover

- The owner picks it with `POST /people/:id/cover`.
- It applies while the face is still `confirmed` or `auto` for that person. There is no foreign key.
- Else the largest confirmed face is the cover (box area, then detection score).

### Ignored faces

- An ignored face is `unassigned` with no person. Only the album owner ignores or restores it.
- `POST /faces/ignore` and `/faces/restore`: `{ faceIds }`, 1 to 200, `guardedWrite`, all or nothing (404, 403).
- Ignore skips faces that are not unassigned. The answer is `{ ignored }` or `{ restored }`.
- `GET /people/ignored?cursor=`: owned albums, newest first, 60 per page, cursor `<ignored_at>|<rowid>`.
- Skip ignored faces in groups, candidates, apply, auto-match and each known-personality query.
- Shared viewers lose the known match also. `known_id` stays, so restore brings it back.
- Confirm clears `ignored_at`. A rescan keeps an ignored face like a confirmed one.
- There are no negative references. A new photo of the same stranger is a new unnamed face.

UI:

- "Ignore group" and a cross on each face on the People page. "Ignore" and "Restore" on the photo card (owner).
- "Ignored faces" is closed by default and makes no request until opened.
- The photo page has "Other faces (N)" (unnamed and not matchable) and "Ignored faces (N)" for the owner.
- Their boxes show only while the section is open. Viewers see all faces.
- `splitFaces` copies `MIN_DET_SCORE` and `MIN_FACE_SIDE` from `matching.ts`. Change both together.

### Person page faces

- One `GET /people/:id/faces?photos=` for each page of photos (1 to 48 ids). It writes nothing.
- It runs for the creator. For others it runs only on the Faces tab.
- Query key `['person-faces', personId, photoIds]`. Invalidate it each time that you invalidate `photo-faces`.
- While the next answer loads, the last answer for the same person stays.
- `personPhotoFacesSql` starts from the photo ids. Keep the unary `+` on person and status
  (`query-plans.test.ts` pins the plan). There is no role check: invisible rows match nothing.

## Costs

### Index rules

Migration `0021` is additive. `idx_faces_assign_status` and `idx_faces_known_photo` stay.

- A new status index was measured to slow old queries: people cover query about 29% more rows read.
- With a wider index, the old groups query read about 240 times more.
- `idx_faces_ignored`, `idx_faces_open_status` and `idx_faces_known_shown` are for new queries only.
- Groups and the known list and filter use `INDEXED BY`. Other tests write `+ignored_at`.

### Person page faces (local D1, 48 photos, 3 faces each)

| Case | Rows read | Statements |
|---|---|---|
| Now | 336 (0 written) | 1 |
| Before (48 requests) | 527 | 96 |
| Viewer of a shared album, auto faces, no labels | 432 | 1 |

Viewer labels were not measured.

### Ignored faces (local test runtime, 4,000 photos, 16,000 faces, with and without `ANALYZE`)

- With nothing ignored, rows read are the same as before on each face route, also for the old code on the new schema.
- With 40% of unassigned faces ignored, known list, filter and album views read fewer rows. A match page reads 4 to 8%
  more, because it walks past ignored faces.
- Writes rise by about one row per face inserted or changing status (two with a known match): a five-face re-scan 53 to
  66, confirm 10 faces 40 to 51, 50 known-match updates 100 to 150.
- `POST /faces/ignore` and `/restore`: 2 statements, key lookups only.
- `GET /people/ignored`: one probe and one walk of `idx_faces_ignored`.
- The migration was additive for a reason: other index designs made the cover or groups query much slower.

