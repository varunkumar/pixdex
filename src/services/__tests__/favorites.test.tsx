import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FAVOURITES_ALBUM, FAVOURITES_LABEL, albumLabel, patchFavorite, useToggleFavorite } from '../favorites';
import { workerApiClient } from '../api/WorkerApiClient';

describe('albumLabel', () => {
  it('shows Favourites for the reserved name and any other name unchanged', () => {
    expect(FAVOURITES_LABEL).toBe('Favourites');
    expect(albumLabel(FAVOURITES_ALBUM)).toBe('Favourites');
    expect(albumLabel('Kanha')).toBe('Kanha');
  });
});

describe('patchFavorite', () => {
  it('sets the flag on one photo and keeps the others and the same object when nothing matches', () => {
    const page = { results: [{ id: 'a', favorite: false }, { id: 'b', favorite: false }], total: 2 };
    const next = patchFavorite(page, 'a', true) as typeof page;
    expect(next.results).toEqual([{ id: 'a', favorite: true }, { id: 'b', favorite: false }]);
    expect(patchFavorite(page, 'zzz', true)).toBe(page);
  });

  it('patches a single photo and leaves a photo without the flag alone', () => {
    expect(patchFavorite({ id: 'a', favorite: false }, 'a', true)).toEqual({ id: 'a', favorite: true });
    const noFlag = { id: 'a' };
    expect(patchFavorite(noFlag, 'a', true)).toBe(noFlag);
  });

  it('ignores data that is not a photo or a page', () => {
    expect(patchFavorite(undefined, 'a', true)).toBeUndefined();
    expect(patchFavorite(['x'], 'a', true)).toEqual(['x']);
  });
});

describe('useToggleFavorite', () => {
  let client: QueryClient;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.restoreAllMocks();
  });

  it('writes through the client, patches cached photos and refreshes the Favourites queries only', async () => {
    const spy = vi.spyOn(workerApiClient, 'setFavorite').mockResolvedValue();
    client.setQueryData(['photo', 'a'], { id: 'a', favorite: false });
    client.setQueryData(['album-photos', 'Kanha', 1], { results: [{ id: 'a', favorite: false }], total: 1 });
    client.setQueryData(['album-photos', FAVOURITES_ALBUM, 1], { results: [], total: 0 });
    client.setQueryData(['album-photos', 'Other', 1], { results: [{ id: 'z', favorite: false }], total: 1 });
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    const { result } = renderHook(() => useToggleFavorite(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ id: 'a', on: true });
    });

    expect(spy).toHaveBeenCalledWith('a', true);
    expect(client.getQueryData(['photo', 'a'])).toEqual({ id: 'a', favorite: true });
    expect(client.getQueryData(['album-photos', 'Kanha', 1])).toEqual({ results: [{ id: 'a', favorite: true }], total: 1 });
    expect(client.getQueryData(['album-photos', 'Other', 1])).toEqual({ results: [{ id: 'z', favorite: false }], total: 1 });
    const keys = invalidate.mock.calls.map((c) => c[0]);
    expect(keys.some((k) => typeof k?.predicate === 'function' && k.predicate({ queryKey: ['album-photos', FAVOURITES_ALBUM, 1] } as never))).toBe(true);
    expect(keys.some((k) => typeof k?.predicate === 'function' && k.predicate({ queryKey: ['album-photos', 'Kanha', 1] } as never))).toBe(false);
    expect(keys).toContainEqual({ queryKey: ['albums-page'] });
  });

  it('leaves the caches alone and rejects when the write fails', async () => {
    vi.spyOn(workerApiClient, 'setFavorite').mockRejectedValue(new Error('Could not save: 409'));
    client.setQueryData(['photo', 'a'], { id: 'a', favorite: false });
    const { result } = renderHook(() => useToggleFavorite(), { wrapper });
    await act(async () => {
      result.current.mutate({ id: 'a', on: true });
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(client.getQueryData(['photo', 'a'])).toEqual({ id: 'a', favorite: false });
  });
});
