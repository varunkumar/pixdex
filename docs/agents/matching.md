# Face matching and auto-match review

Read this note before you change matching, references, match runs, "Review auto matches" or "To review". Read
[people](people.md) first.

## Parts

| Area | Files and routes |
|---|---|
| Matching | `worker/src/people/` (`matching.ts`, `autoMatch.ts`, `referenceSelection.ts`), `routes/people.ts` |
| Match queue | `src/services/matchQueue.ts`, `src/hooks/useMatchQueue.ts`, `components/MatchStatus.tsx` |
| Review UI | `ReviewAutoFaces.tsx` (`/people/:id/review`), `ReviewQueue.tsx` (`/review`), `services/reviewVisit.ts` |
| Routes | `POST /people/:id/match`, `GET` and `POST .../auto-faces(/review)`, `GET /people/review-queue` |

## Rules

- Matching only writes `auto`. It never changes a confirmed face.
- Matching never crosses owners. References are cached for each owner.
- In `MATCH_CANDIDATES_SQL`, keep the unary `+` on `assign_status` and the CROSS JOINs.
  It must walk `faces` by rowid and stop at the page size. A test pins the plan.
- Keep the two match phases separate.
- Each write that changes confirmed faces calls `refreshReferences` after it commits.
  Pass the persons that gained a face and the face ids that left one.
- Never choose references at load time. Deleting a person deletes their references.
- Frontend code queues match runs in `matchQueueFor`. Do not await `matchPersonAll` in a component.
- A review changes only faces that are still `auto` for that person, in an owned album, at write time.
- Do not use `confirmFacesStmts` for review. It clears ignores and rejections.
- Do not add a "confirm all" for faces that were not shown.
- After a change to auto faces, call `markReviewQueueStale`. Do not refetch the queue immediately.

## Behaviour

### Constants

| Name | Value | Meaning |
|---|---|---|
| `AUTO_THRESHOLD` | 0.5 | Score to attach a face as `auto` |
| `SUGGEST_THRESHOLD` | 0.4 | Score to suggest a face for review |
| `MIN_DET_SCORE` | 0.7 | Detection score of a matchable face |
| `MIN_FACE_SIDE` | 0.05 | Smallest side, as a part of the image |
| `REFERENCES_PER_PERSON` | 30 | Reference faces for each person |
| `FACE_PAGE_SIZE` | 100 | Faces in each match page |
| `GROUPS_PAGE_SIZE` | 50 | Faces in each group page |
| `MAX_AUTO_MATCH_MACS` | 1,500,000 | Ingest budget: faces x references x 512 |

The score of a face is its best dot product against the references of a person. Embeddings are 512 floats, read as a
`Float32Array` view.

### When matching runs

- At ingest (`autoMatch.ts`). Faces past the budget stay `unassigned` and count in `skipped`. One face is always scored.
- After a person names a face or group.
- From "Re-run matching" on the person page.
- Ingest uses `loadReferencesCached` (60 s). It can miss a very recent confirmation. Owner runs are not cached.

### References

- Table `person_references (person_id, face_id)` (migration `0023`).
- Choice: bucket confirmed faces by photo year (no date is one bucket). Rank by box area, `det_score`, rowid.
  Take turns across buckets until 30.
- The migration backfill repeats the rule (`PERSON_REFERENCES_BACKFILL_SQL`). Change both together.
- `refreshReferences` reads the choice, then writes only the difference. It never throws.
- The first page of Re-run matching also runs it.
- `loadReferences` ignores a row whose face is not confirmed for the person.
- In tests, `REFERENCE_FIXTURE_SQL` makes inserted confirmed faces references.

### Match run

- Without `from`: unnamed faces and the auto faces of other people (Re-run matching, Review suggestions).
- With `from` (50 person ids at most, usually none): unnamed faces, then the auto faces of those people.
- Phase 1 is `MATCH_UNNAMED_SQL`, cursor `<rowid>`. Phase 2 is `MATCH_MOVED_SQL`, cursor `m<rowid>`, first `m0`.
- The automatic run after naming always sends `from`. Use `matchAfterNaming`.
- Record "Not X" and "Remove name" with `noteRemovedName` (browser memory; a reload loses it).
- The queue runs one person at a time and does not queue a person twice. Closing the tab stops it (the browser asks).
- After a save, `refreshAfterNaming` removes the named faces from cached groups, with no group refetch.

### Review auto matches

- `GET /people/:id/auto-faces?cursor=`: weakest first, 48 per page, cursor `<score>|<rowid>`.
- `POST /people/:id/auto-faces/review`: `{ confirm?, reject? }`, 1 to 200 ids, disjoint, `guardedWrite`.
- It returns the ids that it changed. `REVIEWABLE_SQL` checks each face again at write time.
- All faces start selected. The buttons act on the shown page only, after all pictures load.
- A picture that fails is in neither list. The page query does not refetch under the selections.
- "Confirm X" in the photo menu needs `canEdit` on the person and on the photo. Confirm starts no match run.

### To review

- `GET /people/review-queue` returns `{ people: [{ id, count }] }`, most first, for auto faces in owned albums.
- Names and covers come from `GET /people`. The query key is `['review-queue']`, stale time 5 minutes.
- Only the People page link and `/review` request it. No badge or other page may request it.
- "Next" skips people that are finished in this visit.

## Costs

Measured on local D1. The limits fit the Workers Free plan (CPU time, about 50 D1 queries for each request).

### Match page and runs

Data: 715 confirmed, 8,461 auto, 5,503 ignored and 10,779 unnamed non-matchable faces, 16 people.

| Case | Requests | Rows read |
|---|---|---|
| Full run | 80 | about 41K |
| Name an unnamed face | 1 | about 11K |
| Correction from a person with 529 auto faces | 7 | about 16K |
| The same correction with one query for both phases | not recorded | 70K |

- No extra writes. Phase 2 reads grow with the auto faces of the other person.
- Through the status index, each page read and sorted all candidates. On the real database (about 14,000
  candidates), the first page went from 80,952 to 540 rows read.
- Apply and ingest matching write with one set-based `UPDATE ... json_each`.

### References

| Action | Rows read | Rows written |
|---|---|---|
| Load 356 references, 16 people | 1,099 (about 3 each) | 0 |
| Refresh, 116 / 530 / 3,000 confirmed faces | 954 / 4,266 / 24,026 | 3 to 60 |
| Refresh with no person affected | about 7 | 0 |
| Migration backfill, 716 confirmed faces | 6,012 | 712 |

Match quality before and after references was not measured.

### Review

| Action | Rows read | Rows written |
|---|---|---|
| Review queue, 530 / 3,000 / 8,500 pending faces | 2,671 / 14,898 / 42,123 | 0 |
| First review page, 530 / 3,000 faces | 2.8K / 15K | 0 |
| Page through 3,000 faces with no change | 577K total | 0 |
| Review of 48 faces | 432 to 672 | 192 to 336 |

- Paging 530 faces with no change: 12 pages, 20,646 rows. Confirming or rejecting makes later pages read less.
- 48 faces that no longer qualify: 146 rows read, 0 written. A review page also loads up to 48 face crops.
- A refresh adds about 160 rows read by its two writing statements and 3 more D1 queries.
- Confirming a 3,000-face person over 63 pages can add about 750,000 rows in the worst case (530 faces: about 25,000).
- The review reads no embeddings and maps 48 rows at most. Real D1 rows are not measured.

### CPU

A micro-benchmark on Apple silicon (decode and score only) gave 5 to 9 ms for 300 faces x 30 references, 6 to 10 ms
for groups of 150, and 8 to 12 ms for ingest of 10 faces x 50 people x 30 references. The limits are tighter now. Real
Worker CPU was not measured. Measure with `wrangler tail` before you change the constants.
