import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useCloseShow } from '../../hooks/useCloseShow';
import { useMe } from '../../hooks/useMe';
import { usePageTitle } from '../../hooks/usePageTitle';
import { hasWebGpu } from '../../mosaic/support';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { readPicks } from '../../slideshow/picks';
import { MIN_SLIDESHOW_PHOTOS } from '../../slideshow/timeline';
import ShowDialog, { ShowLoading, ShowNotice } from '../ShowDialog';
import SlideshowShow from './SlideshowShow';

type Failure = 'pictures' | 'device';
const FAILURES: Record<Failure, string> = {
  device: 'The slideshow cannot show on this device.',
  pictures: 'The photos did not load.',
};
const status = (error: unknown) => (error as { status?: number } | null)?.status;

/** The full-screen slideshow of the photos that the viewer picked in one album. */
export default function SlideshowPage() {
  const { name = '' } = useParams();
  const title = `Slideshow of ${name}`;
  usePageTitle(title);
  const close = useCloseShow(name);
  const me = useMe();
  const [supported] = useState(hasWebGpu);
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<Failure | null>(null);
  const navigate = useNavigate();
  /** The album page uses this query too. It gives nothing for an album that the viewer cannot see. */
  const album = useQuery({
    queryKey: ['album-summary', name],
    queryFn: async () => (await workerApiClient.getAlbumsPage({ limit: 1, name })).albums[0] ?? null,
    enabled: supported,
    retry: false,
  });
  const photos = useMemo(() => (me.loading ? null : readPicks(me.email ?? '', name)), [me.loading, me.email, name]);

  const fail = useCallback((what: Failure) => setFailure(what), []);
  const editPhotos = () => navigate(`/albums/${encodeURIComponent(name)}?pick=1`, { replace: true });

  const notFound = album.data === null || status(album.error) === 404;
  const problem: { text: string; action?: { label: string; onClick: () => void } } | null = !supported
    ? { text: 'This browser cannot show the slideshow.' }
    : notFound
      ? { text: 'This album was not found.' }
      : album.isError && !album.data
        ? { text: 'Could not load the album.', action: { label: 'Retry', onClick: () => void album.refetch() } }
        : album.data && photos && photos.length < MIN_SLIDESHOW_PHOTOS
          ? {
              text: `The slideshow needs ${MIN_SLIDESHOW_PHOTOS} photos or more.`,
              action: { label: 'Pick photos', onClick: editPhotos },
            }
          : failure
            ? {
                text: FAILURES[failure],
                action: {
                  label: 'Retry',
                  onClick: () => {
                    setFailure(null);
                    setAttempt((n) => n + 1);
                  },
                },
              }
            : null;

  const closing = { label: 'Close slideshow', onClick: close };

  return (
    <ShowDialog label="Slideshow" title={title} onClose={close}>
      {problem ? (
        <ShowNotice text={problem.text} actions={problem.action ? [problem.action] : []} close={closing} />
      ) : album.data && photos ? (
        <SlideshowShow
          key={`${attempt}:${name}`}
          album={name}
          photos={photos}
          viewer={me.email}
          onClose={close}
          onEdit={editPhotos}
          onError={fail}
        />
      ) : (
        <ShowLoading label="Loading the slideshow" close={closing} />
      )}
    </ShowDialog>
  );
}
