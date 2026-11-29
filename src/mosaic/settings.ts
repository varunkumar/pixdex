import { isTrack, type TrackId } from './music/tracks';
import { HOLD_MAX_MS, HOLD_MIN_MS } from './timeline';

/** The choices of a viewer for one set of people. A null track is "Off". */
export interface ShowSettings {
  track: TrackId | null;
  /** The time for each person, by person id. A person without a value has the default time. */
  holds: Record<string, number>;
}

type Stored = ShowSettings & { at: number };

const KEY = 'pixdex.mosaic.show';
const MAX_SETS = 20;

const entryKey = (viewer: string, ids: string[]) => `${viewer}|${[...ids].sort().join(',')}`;

function readAll(): Record<string, Stored> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, Stored>) : {};
  } catch {
    return {};
  }
}

export function readShow(viewer: string, ids: string[]): ShowSettings | null {
  const stored = readAll()[entryKey(viewer, ids)];
  if (!stored) return null;
  const holds = Object.fromEntries(
    Object.entries(stored.holds ?? {})
      .filter(([, ms]) => Number.isFinite(ms))
      .map(([id, ms]) => [id, Math.min(HOLD_MAX_MS, Math.max(HOLD_MIN_MS, ms))])
  );
  return { track: isTrack(stored.track) ? stored.track : null, holds };
}

/** Saves the choices and drops the oldest sets after the limit. Never throws. */
export function writeShow(viewer: string, ids: string[], settings: ShowSettings, now: number): void {
  const all = { ...readAll(), [entryKey(viewer, ids)]: { ...settings, at: now } };
  const newest = Object.entries(all)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, MAX_SETS);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(newest)));
  } catch {
    // Private mode or a full quota: the choices still serve this visit.
  }
}
