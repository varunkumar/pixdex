# Mosaic music and time for each person: design

Date: 2026-11-29. Status: approved.
Builds on [`2026-11-29-mosaic-player-design.md`](2026-11-29-mosaic-player-design.md). This document replaces the parts
of that design about sound and the fixed hold time.

## Intent

The owner wants music on the mosaic, and wants to set how long each person shows.

## Goals

- A viewer picks one of five tracks, or none.
- A track covers a show with any number of people.
- Sliders set a different time for each person.
- The downloaded video has the picked track.

## Non-goals and anti-goals

- No uploaded or recorded music. No volume control.
- The feature fails if sound starts with no pick, or if a saved gentle track changes to another track by itself.

## Approaches

| Approach | Trade-off | Result |
|---|---|---|
| The app composes the tracks in code | No files, no licence risk, bars fit any time. Simple sound. | **Selected by the owner** |
| Free recorded tracks (CC0) | Richer. Licence checks, fixed beat. | Rejected |
| Files from the owner | Exact taste. The owner must supply rights and files. | Rejected |

The owner heard three samples and approved the sound. The owner then asked for the two Indian tracks. The names are
the builder's call.

## Tracks

| Name | For | Sound |
|---|---|---|
| Sunshine | Happy moments | Mallets, soft keys, easy beat |
| Forever | People who passed away | Slow piano waltz, soft strings and bells, no drums |
| Celebration | Parties | Fast beat, claps, bright melody |
| Serenity | Calm, devotional or family moments | Bamboo flute over a drone (raga Bhupali) |
| Festival | Indian festivals and weddings | Dhol and tabla groove with a plucked tune |

- The intro has a short opening. Each face starts a new phrase. Four phrases repeat.
- A phrase has a whole number of bars. The bar length changes a little to fit the time.
- With one person, and at the end of a video, the last bar is a final chord.

## Controls

- A music button in the player bar: Off and the five tracks. The first visit is Off.
- A time button: one slider for each selected person, 3 to 15 seconds, default 5, step 1. The owner asked for a
  different time for each person. The 2 s movement and the 2.5 s intro do not change. A change keeps the current place.
- The browser saves the track and the times for each viewer and set of people (20 at most). A new set of people without
  saved values keeps the current ones. An added person has the default time.
- Reduced motion has no timed show. Both buttons are hidden, and the video has no sound.

## Behaviour

- Music plays only while the show time moves: not in pause, lens, card, drag, bridge wait or a hidden tab.
- A browser blocks sound before a tap. After a reload, the first tap or key starts a saved track.
- The video has an AAC track. If the browser cannot encode AAC, the video has no sound and the page says so.
- A change of track, time, people or photos cancels a video.

## Performance

- Worker, D1 and requests: no change. No audio files.
- Browser: a Web Worker composes the sound, one phrase at a time. A phrase buffer is 3 to 7 MB (calculated).
- A video with 4 people at 15 s each is about 69 s. At the measured 30 Mbit/s that is about 250 MB (estimate).

## Left to the builder

Instrument code, scheduling, and the look of the two controls.
