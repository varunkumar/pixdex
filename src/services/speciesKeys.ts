import type { QueryClient } from '@tanstack/react-query';
import { SEARCH_KEYS } from './peopleKeys';

/** What a failed species save tells the user. */
export const speciesError = (err: unknown): string =>
  err instanceof Error && err.message.includes('403')
    ? 'You can only change species in albums you own'
    : 'Could not save the species, try again';

/** Refetch everything that shows species: the photo, the species pages, the grids and the search. */
export const refreshSpecies = (queryClient: QueryClient, photoId?: string) => {
  if (photoId) void queryClient.invalidateQueries({ queryKey: ['photo', photoId] });
  for (const key of ['species', 'species-photos', 'species-suggest', ...SEARCH_KEYS])
    void queryClient.invalidateQueries({ queryKey: [key] });
};
