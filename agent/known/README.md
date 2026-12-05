# Known people list

`people.json` is the curated list of public figures that the agent can suggest in your photos. Each line has a
Wikidata id, a display name and optional aliases. The list is sorted by name.

Run each command in `agent/` as `npm run dev -- <command>`.

## Licences

Reference photos come only from openly licensed Wikimedia Commons images. Only embeddings are stored, never images.

- Accepted: CC0, CC BY, CC BY-SA, public domain, and attribution-only government licences (GODL-India, UK OGL,
  "No restrictions").
- Rejected: NC, ND, GFDL, "Attribution" with no stated licence, fair use and unknown terms.

## Add a person

1. Select a person who can be in your photos. A Commons category with many files is a good sign.
2. Run `known-search "<name>"`. Check the description and the flags. Beware of namesakes.
3. Run `known-add --id Q123 [--name "Display Name"] [--alias "Other Name"]...`.
4. Run `known-check`, or `known-check --offline`. It exits 1 if there are issues.
5. Run `build-known-gallery`.
6. Run `backfill-known --dry-run`, then `backfill-known`.

`known-add` refuses duplicates, non-humans and ids with no portrait and no Commons category. Limits: name 200
characters, 20 aliases of 100 characters each.

## Build the gallery

`build-known-gallery` fetches only new people and reports the reference counts.

- A person needs at least 3 usable photos. Others are excluded, and later runs skip them.
- `--retry-excluded` retries all of them. `--rebuild <id>` retries one. `--full` builds everything again.
- Wikimedia errors are not remembered. A later run tries those people again.

Before you build, set `WIKIMEDIA_CONTACT` (an email or project URL) in `agent/.env`. It is sent only in the
User-Agent. It raises your [Wikimedia rate limit](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits).

| | With a contact | Without |
|---|---|---|
| Wikimedia limit, API requests per minute | 200 | 10 |
| Time between requests | 1.5 s | 6.5 s |

- The build is slow on purpose: one request at a time, about 4 for each person.
- On a 429 answer, it waits as long as Wikimedia asks. After 5 failed people in a row, it saves and stops.
- It is safe to run again. Finished people are kept.

## Back up and restore

The gallery has a backup in your private R2 bucket.

- A changed build pushes it. An unchanged build pushes only if no backup exists.
- On a new computer, run `known-gallery-pull`. This avoids a build of many hours.
- `known-gallery-push` backs up at once. `known-gallery-pull --force` replaces a local file.
- `build-known-gallery` restores the backup first if the local file is missing. `--full` skips this.

> [!NOTE]
> A new scan on a computer with no gallery file removes known matches from those faces. Run `backfill-known` to
> restore them.

## Match existing photos

`backfill-known --dry-run` writes nothing. It prints counts, the top 20 for each person, a score histogram and 10 sample
face ids. `backfill-known` fills faces that have no known match.

- Use `--rescore` after a threshold change, after you remove a person, or after `--rebuild`.
- If the Worker route is slow, use `--page-size <n>` (1 to 100).

## Pick faces by hand

`known-pick [--id <Q-id>...] [--port <n>]` is for excluded people. It needs the sidecar and `WIKIMEDIA_CONTACT`.

1. Run the command and open the printed `127.0.0.1` URL. It has a random token for this run.
2. Click each box that shows the person, or Tab to it and press Space. A dashed amber box is only a suggestion.
3. Press Enter to save (1 to 10 faces), S to skip, or D to finish.
4. Run `backfill-known --rescore`.

- A red box warns that a picked face does not agree with the others.
- Saved people are trusted. A person with one photo matches weakly.
- Downloads are cached in `agent/.index-state/known-pick-cache/`. Delete the folder to fetch again.

## Remove or repair a person

- To remove: delete the line in `people.json`, run `build-known-gallery`, then `backfill-known --rescore`.
- To repair a weak person: run `build-known-gallery --rebuild <id>`. If it stays weak, remove it.

## Group photos

The build uses single-face photos first. Then it can use group photos, only if the person already has a reference.

| Constant | Value | Meaning |
|---|---|---|
| `MAX_GROUP_FACES` | 12 | A photo with more faces is skipped |
| `GROUP_PHOTO_LIMIT` | 15 | Group photos tried for each person |
| `MIN_DET_SCORE` | 0.6 | Faces below this detection score are ignored |
| `GROUP_MIN_COSINE` | 0.5 | Smallest similarity of the best face to a reference |
| `GROUP_MARGIN` | 0.1 | Smallest lead over the second-best face |

The constants are in `agent/src/known/buildGallery.ts` and are first guesses. If wrong faces get in, raise the last two.
Batched requests stay below `MAX_QUERY_CHARS` (6000) to avoid HTTP 414.
