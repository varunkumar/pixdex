import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { workerApiClient } from './api/WorkerApiClient';

/** The reserved album name the Worker uses for the caller's own Favourites. Never shown to people. */
export const FAVOURITES_ALBUM = '@favourites';
export const FAVOURITES_LABEL = 'Favourites';

/** The text to show for an album name: the reserved name reads as "Favourites". */
export const albumLabel = (name: string): string => (name === FAVOURITES_ALBUM ? FAVOURITES_LABEL : name);

interface Flagged {
  id: string;
  favorite?: boolean;
}

const isFlagged = (v: unknown): v is Flagged =>
  typeof v === 'object' && v !== null && typeof (v as Flagged).id === 'string';

/**
 * Returns `data` with the favourite flag of one photo set. It handles one photo, or a page `{ results: photo[] }`.
 * A photo without the flag (the Worker sent none) stays as it is. Returns the same object when nothing changes.
 */
export function patchFavorite(data: unknown, id: string, on: boolean): unknown {
  if (isFlagged(data)) return data.id === id && data.favorite !== undefined && data.favorite !== on ? { ...data, favorite: on } : data;
  const results = (data as { results?: unknown } | null | undefined)?.results;
  if (!Array.isArray(results)) return data;
  let changed = false;
  const next = results.map((p) => {
    const patched = isFlagged(p) ? patchFavorite(p, id, on) : p;
    if (patched !== p) changed = true;
    return patched;
  });
  return changed ? { ...(data as object), results: next } : data;
}

const PHOTO_LIST_KEYS = new Set(['search', 'album-photos', 'person-photos', 'recent-photos', 'dailyPick']);

function applyFavorite(client: QueryClient, id: string, on: boolean): void {
  client.setQueryData(['photo', id], (old: unknown) => patchFavorite(old, id, on));
  client.setQueriesData({ predicate: (q) => PHOTO_LIST_KEYS.has(String(q.queryKey[0])) }, (old: unknown) =>
    patchFavorite(old, id, on)
  );
  // Only what shows the Favourites list or its counts needs a new read. A page of another album just got its flag.
  void client.invalidateQueries({ predicate: (q) => q.queryKey.includes(FAVOURITES_ALBUM) });
  void client.invalidateQueries({ queryKey: ['albums-page'] });
}

/** Adds or removes one favourite. The caches change after the Worker accepts it, so a refusal shows no false heart. */
export function useToggleFavorite() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, on }: { id: string; on: boolean }) => workerApiClient.setFavorite(id, on),
    onSuccess: (_data, { id, on }) => applyFavorite(client, id, on),
  });
}
