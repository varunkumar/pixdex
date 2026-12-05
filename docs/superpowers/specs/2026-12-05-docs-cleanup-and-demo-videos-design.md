# Docs cleanup and demo videos: design

## Intent

The living docs are too long and too dense for people and for coding agents. Later sessions must not add unstructured
text. The README must also show the three animated features.

## Goals

- One style guide with a fixed structure for each doc type.
- A size limit for each living doc, enforced by the pre-commit hook.
- A one-time rewrite of all living docs in ASD-STE100.
- Three demo videos with sound and invented data: People Galaxy, album slideshow (16 photos), mosaic (3 people).

## Non-goals

- No change to app behavior. No Worker CPU or D1 cost.
- No rewrite of `docs/superpowers/`. It is an archive.

## Constraints

- Keep all binding rules, invariants and measured costs.
- A README does not play an MP4 from the repository. Show a silent animated preview that links to the MP4.
- No real photos or people.

## Approaches

- Videos from the app's own MP4 export in Chrome with mock data (picked): real renderer and real music.
- Screen capture of the live page: lower quality, and audio capture needs extra tools.
- Videos made with ffmpeg only: they do not show the product.
- Docs: rewrite in place (picked) keeps links stable. A new tree breaks links in code comments and in `AGENTS.md`.

## Left to the builder

Limits, file splits, preview format, video length and size.
