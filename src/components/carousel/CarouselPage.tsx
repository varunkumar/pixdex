import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { useCloseShow } from '../../hooks/useCloseShow';
import { useHistoryState } from '../../hooks/useHistoryState';
import { useMe } from '../../hooks/useMe';
import { usePageTitle } from '../../hooks/usePageTitle';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import ShowDialog, { ShowLoading, ShowNotice } from '../ShowDialog';
import CarouselShow from './CarouselShow';

/** The next page is asked for when this many photos are left. */
const NEAR_END = 20;

/** All photos of one album as a full-screen show. */
export default function CarouselPage() {
  const { name = '' } = useParams();
  const title = `Photos of ${name}`;
  usePageTitle(title);
  const me = useMe();
  const onClose = useCloseShow(name);
  const [index, setIndex] = useHistoryState('carousel:index', 0);

  const list = useInfiniteQuery({
    queryKey: ['carousel', me.email, name],
    queryFn: ({ pageParam }) => workerApiClient.getCarouselPage(name, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next ?? undefined,
    enabled: !me.loading,
    // Pages that a visit has loaded stay as they are for that visit.
    staleTime: Infinity,
    retry: false,
  });
  const { data, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = list;
  const photos = useMemo(() => data?.pages.flatMap((page) => page.photos) ?? [], [data]);

  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError && index >= photos.length - NEAR_END) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, index, photos.length, fetchNextPage]);

  const close = { label: 'Close carousel', onClick: onClose };
  // Back can ask for a photo of a page that is not here yet.
  const waiting = index >= photos.length && hasNextPage && !isFetchNextPageError;

  let content;
  if (list.isError && !data) {
    const missing = (list.error as { status?: number }).status === 404;
    content = (
      <ShowNotice
        text={missing ? 'This album was not found.' : 'Could not load the photos.'}
        actions={missing ? [] : [{ label: 'Retry', onClick: () => void list.refetch() }]}
        close={close}
      />
    );
  } else if (data && !photos.length && !hasNextPage) {
    content = <ShowNotice text="This album has no photos." close={close} />;
  } else if (!photos.length || waiting) {
    content = <ShowLoading label="Loading the photos" close={close} />;
  } else {
    content = (
      <CarouselShow
        key={name}
        photos={photos}
        index={index}
        setIndex={setIndex}
        // The album count can be older than the list, so the end of the list is the truth.
        total={hasNextPage ? Math.max(data!.pages[0].total, photos.length) : photos.length}
        more={hasNextPage}
        viewer={me.email}
        pageFailed={isFetchNextPageError}
        onRetry={() => void fetchNextPage()}
        onClose={onClose}
      />
    );
  }
  return (
    <ShowDialog label="Carousel" title={title} onClose={onClose}>
      {content}
    </ShowDialog>
  );
}
