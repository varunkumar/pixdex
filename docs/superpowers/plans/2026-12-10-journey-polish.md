# Journey polish implementation plan

**Spec:** `docs/superpowers/specs/2026-12-10-journey-polish-design.md`

## Tasks

1. Data and timeline: `cards` in `JourneyData` (TS and Worker zod, optional). `open` and `close` segments.
   `musicSpans(timeline)` without a lead. Tests in `timeline.test.ts` and the Worker journeys test.
2. Near-plane clip: `depthOf(frame, p)` and `clipLine` in `overlay.ts`. Test: a route behind the camera gives no
   flipped points.
3. Overlay: numbered pins, grey future stops, the hop, the card number, the opening and closing cards, the credit.
4. Stage: mosaic player, soundtrack, the new bar (timeline blocks, Music, 🎨, ⏱, full screen). Remove `LookPanel`.
5. Export: no `withCards`; the track lives in the editor; music composed in the background.
6. Background route retry (30 s, 2 min, 10 min). Remove the Retry button.
7. Album chips with a typeahead.
8. Stops in time order. "Add stop" popover with the spare GPS spots.
9. Collapsible stop rows with the leg inside, Dock strip, lightbox.
10. Opening and closing card rows.
11. Docs, demo video, README entry, checks, version bump, pull request.
