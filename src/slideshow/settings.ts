import { isTrack, type TrackId } from '../mosaic/music/tracks';
import { isLook, type Look } from './layout/types';
import { MINUTES, type Minutes } from './timeline';

/** The choices of a viewer for the slideshow. A null track is "Off". */
export interface SlideshowChoices {
  look: Look;
  minutes: Minutes;
  track: TrackId | null;
}

const KEY = 'pixdex.slideshow.show';

function readAll(): Record<string, Partial<SlideshowChoices>> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, Partial<SlideshowChoices>>) : {};
  } catch {
    return {};
  }
}

export function readSlideshow(viewer: string): SlideshowChoices | null {
  const stored = readAll()[viewer];
  if (!stored) return null;
  return {
    look: isLook(stored.look) ? stored.look : 'drift',
    minutes: MINUTES.find((m) => m === stored.minutes) ?? 1,
    track: isTrack(stored.track) ? stored.track : null,
  };
}

/** Never throws. */
export function writeSlideshow(viewer: string, choices: SlideshowChoices): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [viewer]: choices }));
  } catch {
    // Private mode or a full quota: the choices still serve this visit.
  }
}
