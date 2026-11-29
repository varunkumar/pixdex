import { isTrack, type TrackId } from '../mosaic/music/tracks';
import { YEAR_MAX_MS, YEAR_MIN_MS, YEAR_MS } from './timeline';

/** The choices of a viewer for the galaxy. A null track is "Off". */
export interface GalaxyShow {
  track: TrackId | null;
  yearMs: number;
}

const KEY = 'pixdex.galaxy.show';

function readAll(): Record<string, Partial<GalaxyShow>> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, Partial<GalaxyShow>>) : {};
  } catch {
    return {};
  }
}

export function readGalaxyShow(viewer: string): GalaxyShow | null {
  const stored = readAll()[viewer];
  if (!stored) return null;
  const yearMs = Number.isFinite(stored.yearMs) ? Math.min(YEAR_MAX_MS, Math.max(YEAR_MIN_MS, stored.yearMs!)) : YEAR_MS;
  return { track: isTrack(stored.track) ? stored.track : null, yearMs };
}

/** Never throws. */
export function writeGalaxyShow(viewer: string, show: GalaxyShow): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [viewer]: show }));
  } catch {
    // Private mode or a full quota: the choices still serve this visit.
  }
}
