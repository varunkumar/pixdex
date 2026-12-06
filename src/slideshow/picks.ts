import { useState } from 'react';

/** A photo that a viewer picked for the slideshow of an album. */
export interface PickedForShow {
  id: string;
  /** The name of its thumbnail. */
  hash: string;
}

export const MAX_PICKS = 20;

const KEY = 'pixdex.slideshow.picks';

type Stored = Record<string, Record<string, unknown>>;

/** Picks that the storage did not take. They serve this visit. */
const unsaved = new Map<string, PickedForShow[]>();

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const own = (record: Record<string, unknown>, key: string) => (Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined);

function readAll(): Stored {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
    return isRecord(parsed) ? (parsed as Stored) : {};
  } catch {
    return {};
  }
}

function clean(list: unknown): PickedForShow[] {
  if (!Array.isArray(list)) return [];
  const picks = new Map<string, PickedForShow>();
  for (const entry of list) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.hash !== 'string') continue;
    picks.set(entry.id, { id: entry.id, hash: entry.hash });
  }
  return [...picks.values()].slice(0, MAX_PICKS);
}

export function readPicks(viewer: string, album: string): PickedForShow[] {
  const kept = unsaved.get(JSON.stringify([viewer, album]));
  if (kept) return kept;
  const albums = own(readAll(), viewer);
  return isRecord(albums) ? clean(own(albums, album)) : [];
}

/** Never throws. */
export function writePicks(viewer: string, album: string, picks: PickedForShow[]): void {
  const key = JSON.stringify([viewer, album]);
  try {
    const all = readAll();
    const before = own(all, viewer);
    // Entries, so that a name such as `__proto__` is a plain key.
    const albums = new Map(Object.entries(isRecord(before) ? before : {}));
    if (picks.length) albums.set(album, picks);
    else albums.delete(album);
    const viewers = new Map<string, unknown>(Object.entries(all)).set(viewer, Object.fromEntries(albums));
    window.localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(viewers)));
    unsaved.delete(key);
  } catch {
    // Private mode or a full quota.
    unsaved.set(key, picks);
  }
}

/** Adds or removes a photo. It adds none to a full list. */
export function togglePick(picks: PickedForShow[], pick: PickedForShow): PickedForShow[] {
  if (picks.some((p) => p.id === pick.id)) return picks.filter((p) => p.id !== pick.id);
  return picks.length < MAX_PICKS ? [...picks, pick] : picks;
}

/** The picks of one viewer for one album, saved at each change. */
export function usePicks(viewer: string, album: string): [PickedForShow[], (next: PickedForShow[]) => void] {
  const key = JSON.stringify([viewer, album]);
  const [held, setHeld] = useState(() => ({ key, picks: readPicks(viewer, album) }));
  // Another viewer or album: adjust during render, before anything is shown.
  if (held.key !== key) setHeld({ key, picks: readPicks(viewer, album) });
  return [
    held.picks,
    (picks) => {
      writePicks(viewer, album, picks);
      setHeld({ key, picks });
    },
  ];
}
