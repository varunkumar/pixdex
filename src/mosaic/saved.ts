import type { MosaicPhoto } from '../types/api';

/** A photo list that the browser keeps until the viewer regenerates it. */
export interface SavedMosaic {
  photos: MosaicPhoto[];
  savedAt: number;
}

export const MAX_SAVED = 20;
export const REGENERATE_AFTER_MS = 10 * 60 * 1000;

const KEY = 'pixdex.mosaic';

/** One entry for each viewer and set of people, whatever the order of the people. */
const entryKey = (viewer: string, ids: string[]) => `${viewer}|${[...ids].sort().join(',')}`;

function isSaved(value: unknown): value is SavedMosaic {
  const saved = value as SavedMosaic | null;
  return (
    typeof saved?.savedAt === 'number' &&
    Array.isArray(saved.photos) &&
    saved.photos.length > 0 &&
    saved.photos.every((p) => typeof p?.id === 'string' && typeof p.thumbnailUrl === 'string')
  );
}

function readAll(): Record<string, SavedMosaic> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, SavedMosaic] => isSaved(entry[1])));
  } catch {
    return {};
  }
}

export function readSaved(viewer: string, ids: string[]): SavedMosaic | null {
  return readAll()[entryKey(viewer, ids)] ?? null;
}

/** Saves the list and drops the oldest lists after the limit. An empty list is not stored. Never throws. */
export function writeSaved(viewer: string, ids: string[], photos: MosaicPhoto[], now: number): SavedMosaic {
  const saved = { photos, savedAt: now };
  if (photos.length === 0) return saved;
  const all = { ...readAll(), [entryKey(viewer, ids)]: saved };
  const newest = Object.entries(all)
    .sort((a, b) => b[1].savedAt - a[1].savedAt)
    .slice(0, MAX_SAVED);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(newest)));
  } catch {
    // Private mode or a full quota: the list still serves this visit.
  }
  return saved;
}
