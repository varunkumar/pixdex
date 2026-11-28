import type { MosaicPhoto } from '../types/api';

/** A photo list that the browser keeps until the viewer regenerates it. */
export interface SavedMosaic {
  photos: MosaicPhoto[];
  savedAt: number;
}

/** The people of one saved list, the page person first, and when the list was made. */
export interface SavedGroup {
  ids: string[];
  savedAt: number;
}

/** A stored list. Lists of the first version have no `ids`. */
type Stored = SavedMosaic & { ids?: unknown };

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

function readAll(): Record<string, Stored> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, Stored] => isSaved(entry[1])));
  } catch {
    return {};
  }
}

export function readSaved(viewer: string, ids: string[]): SavedMosaic | null {
  const stored = readAll()[entryKey(viewer, ids)];
  return stored ? { photos: stored.photos, savedAt: stored.savedAt } : null;
}

function store(all: Record<string, Stored>) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Private mode or a full quota: the list still serves this visit.
  }
}

/** Saves the list and drops the oldest lists after the limit. An empty list is not stored. Never throws. */
export function writeSaved(viewer: string, ids: string[], photos: MosaicPhoto[], now: number): SavedMosaic {
  const saved = { photos, savedAt: now };
  if (photos.length === 0) return saved;
  const all = { ...readAll(), [entryKey(viewer, ids)]: { ...saved, ids } };
  const newest = Object.entries(all)
    .sort((a, b) => b[1].savedAt - a[1].savedAt)
    .slice(0, MAX_SAVED);
  store(Object.fromEntries(newest));
  return saved;
}

/** The saved groups of a viewer, newest first. */
export function listSaved(viewer: string): SavedGroup[] {
  return Object.entries(readAll())
    .flatMap(([key, saved]) => {
      if (!key.startsWith(`${viewer}|`)) return [];
      const sorted = key.slice(viewer.length + 1);
      // The stored order counts only if it names the same people.
      const order = saved.ids;
      const valid = Array.isArray(order) && order.every((id) => typeof id === 'string') && [...order].sort().join(',') === sorted;
      return [{ ids: valid ? (order as string[]) : sorted.split(','), savedAt: saved.savedAt }];
    })
    .sort((a, b) => b.savedAt - a.savedAt);
}

/** Never throws. */
export function deleteSaved(viewer: string, ids: string[]): void {
  const all = readAll();
  if (!(entryKey(viewer, ids) in all)) return;
  delete all[entryKey(viewer, ids)];
  store(all);
}
