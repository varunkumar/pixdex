import { useEffect, useRef } from 'react';
import { Box, Button, Group, Loader, Text } from '@mantine/core';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useHistoryState } from '../../hooks/useHistoryState';
import { MAP_PAGE } from '../../map/points';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import PhotoGrid from '../PhotoGrid';

/**
 * The photos of the IDs in view, best first, in pages of MAP_PAGE. The query key holds the IDs, so a late answer for an
 * old area never shows in the grid of a new one. The grid scrolls in its own box, and Back keeps its scroll position.
 */
export default function AreaGrid({ ids }: { ids: string[] }) {
  const { data, isPending, error, isFetching, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, refetch } = useInfiniteQuery({
    queryKey: ['map-photos', ids],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => workerApiClient.getMapPhotos(ids.slice(pageParam * MAP_PAGE, (pageParam + 1) * MAP_PAGE)),
    getNextPageParam: (_last, pages) => (pages.length * MAP_PAGE < ids.length ? pages.length : undefined),
    staleTime: 300_000,
  });
  const photos = data?.pages.flat() ?? [];

  const boxRef = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useHistoryState('map-grid-scroll', 0);
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !boxRef.current || photos.length === 0) return;
    restored.current = true;
    boxRef.current.scrollTop = scroll;
  }, [photos.length, scroll]);

  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    // After a failed page, wait for an explicit retry: re-observing would refetch in a loop.
    if (!el || !hasNextPage || isFetchNextPageError) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !isFetchingNextPage) void fetchNextPage();
      },
      { root: boxRef.current, rootMargin: '600px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, photos.length]);

  return (
    <Box ref={boxRef} h="100%" style={{ overflowY: 'auto' }} onScroll={(e) => setScroll(e.currentTarget.scrollTop)} data-testid="area-grid">
      {error && !data ? (
        <Group gap="sm" p="sm">
          <Text c="red">Could not load the photos.</Text>
          <Button size="compact-sm" variant="light" loading={isFetching} onClick={() => void refetch()}>
            Retry
          </Button>
        </Group>
      ) : isPending ? (
        <Group justify="center" py="xl">
          <Loader />
        </Group>
      ) : (
        <PhotoGrid photos={photos} />
      )}
      <div ref={sentinelRef} style={{ height: 1 }} />
      {isFetchNextPageError && (
        <Group justify="center" py="md" gap="sm">
          <Text c="red" size="sm">
            Could not load more photos.
          </Text>
          <Button size="compact-sm" variant="light" loading={isFetchingNextPage} onClick={() => void fetchNextPage()}>
            Retry
          </Button>
        </Group>
      )}
      {isFetchingNextPage && (
        <Group justify="center" py="md">
          <Loader size="sm" />
        </Group>
      )}
    </Box>
  );
}
