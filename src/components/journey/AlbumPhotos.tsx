import { Button, Group, Loader, Modal, Text, UnstyledButton } from '@mantine/core';
import { useInfiniteQuery } from '@tanstack/react-query';
import { thumbUrl } from '../../journey/thumb';
import { MAX_PICKS } from '../../journey/types';
import { workerApiClient } from '../../services/api/WorkerApiClient';

export interface AlbumChoice {
  id: string;
  album: string;
  url: string;
}

interface Props {
  album: string;
  /** The picked photo ids of the stop, in pick order. */
  picks: string[];
  onPick: (c: AlbumChoice) => void;
  onClose: () => void;
}

/**
 * Every photo of one album in time order, 500 a page (`GET /albums/carousel`). A click picks or drops the photo, like
 * the large preview: a third pick replaces the second.
 */
export function AlbumPhotos({ album, picks, onPick, onClose }: Props) {
  const q = useInfiniteQuery({
    queryKey: ['journey-album-all', album],
    queryFn: ({ pageParam }) => workerApiClient.getCarouselPage(album, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next ?? undefined,
    staleTime: 5 * 60_000,
  });
  const photos = q.data?.pages.flatMap((p) => p.photos) ?? [];
  const total = q.data?.pages[0]?.total;
  return (
    <Modal opened onClose={onClose} title={`All photos of ${album}`} size="xl">
      <Group justify="space-between" mb="xs">
        <Text size="xs" c="dimmed">
          {total === undefined ? 'Loading…' : `${total} photos, oldest first`}
        </Text>
        <Text size="xs">{`Pick 1 or ${MAX_PICKS} (${picks.length} picked)`}</Text>
      </Group>
      {q.isError ? (
        <Text size="sm" c="red">
          Could not load the photos of this album.
        </Text>
      ) : (
        <div className="pdx-journey-all-grid">
          {photos.map((p, i) => {
            const at = picks.indexOf(p.id);
            return (
              <UnstyledButton
                key={p.id}
                className="pdx-journey-dock-item pdx-journey-all-item"
                aria-label={`Photo ${i + 1}${at >= 0 ? `, pick ${at + 1}` : ''}`}
                aria-pressed={at >= 0}
                data-picked={at >= 0 || undefined}
                onClick={() => onPick({ id: p.id, album, url: thumbUrl(p.hash) })}
              >
                <img src={thumbUrl(p.hash)} alt="" loading="lazy" />
                {at >= 0 && <span className="pdx-journey-pick-badge">{at + 1}</span>}
              </UnstyledButton>
            );
          })}
        </div>
      )}
      <Group justify="center" mt="sm">
        {q.isFetching && <Loader size="sm" />}
        {q.hasNextPage && !q.isFetchingNextPage && (
          <Button size="xs" variant="default" onClick={() => void q.fetchNextPage()}>
            Show more
          </Button>
        )}
        <Button size="xs" onClick={onClose}>
          Done
        </Button>
      </Group>
    </Modal>
  );
}
