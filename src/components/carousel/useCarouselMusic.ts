import { useEffect, useRef, useState } from 'react';
import { createSoundtrack, type Soundtrack } from '../../mosaic/music/soundtrack';
import { isTrack, PHRASES, type TrackId } from '../../mosaic/music/tracks';
import { createPlayer } from '../../mosaic/player';
import { MOVE_MS } from '../../mosaic/timeline';

/** The length of one phrase of the music. */
const PART_MS = 8000;
/** The step of the music clock. The player takes 100 ms at most for each step. */
const TICK_MS = 50;
/** The track of each viewer. */
const KEY = 'pixdex.carousel.show';

function readAll(): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * The music of the carousel. The photos have no timeline, so the music has its own clock: a player that goes round
 * its parts and moves only while the carousel plays.
 */
export function useCarouselMusic(viewer: string | null, playing: boolean) {
  const [track, setTrack] = useState<TrackId | null>(() => {
    const stored = viewer ? readAll()[viewer] : null;
    return isTrack(stored) ? stored : null;
  });
  const [player] = useState(() =>
    createPlayer({ faces: PHRASES, t: 0, paused: true, reduced: false, holds: PART_MS - MOVE_MS })
  );
  const soundtrack = useRef<Soundtrack | null>(null);
  useEffect(() => {
    const made = createSoundtrack(player);
    soundtrack.current = made;
    return () => made.destroy();
  }, [player]);
  useEffect(() => soundtrack.current!.setTrack(track), [track, player]);

  useEffect(() => {
    player.start(Date.now());
    if (player.get().paused === playing) player.toggle(Date.now());
    if (!playing || !track) return;
    const timer = window.setInterval(() => player.tick(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, [player, playing, track]);

  /** Call from a tap: a browser allows sound only then. */
  const pick = (next: TrackId | null) => {
    soundtrack.current!.setTrack(next);
    setTrack(next);
    if (!viewer) return;
    try {
      window.localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [viewer]: next }));
    } catch {
      // Private mode or a full quota: the choice still serves this visit.
    }
  };
  return { track, pick };
}
