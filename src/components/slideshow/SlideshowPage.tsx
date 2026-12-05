import { useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useCloseShow } from '../../hooks/useCloseShow';
import { useMe } from '../../hooks/useMe';
import { usePageTitle } from '../../hooks/usePageTitle';
import { hasWebGpu } from '../../mosaic/support';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { MIN_SLIDESHOW_PHOTOS } from '../../slideshow/timeline';
import ShowDialog, { ShowLoading, ShowNotice } from '../ShowDialog';
import SlideshowShow from './SlideshowShow';

type Failure = 'pictures' | 'device';
const FAILURES: Record<Failure, string> = {
  device: 'The slideshow cannot show on this device.',
  pictures: 'The photos did not load.',
};
const status = (error: unknown) => (error as { status?: number } | null)?.status;

/** The full-screen slideshow of one album. */
export default function SlideshowPage() {
  const { name = '' } = useParams();
  const title = `Slideshow of ${name}`;
  usePageTitle(title);
  const close = useCloseShow(name);
  const me = useMe();
  const [supported] = useState(hasWebGpu);
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<Failure | null>(null);
  const pool = useQuery({
    queryKey: ['slideshow', me.email, name],
    queryFn: () => workerApiClient.getSlideshow(name),
    enabled: supported && !me.loading,
    // One request serves the visit: a replay picks other photos of the same pool.
    staleTime: Infinity,
    retry: false,
  });

  const fail = useCallback((what: Failure) => setFailure(what), []);

  const photos = pool.data?.photos;
  const problem = !supported
    ? { text: 'This browser cannot show the slideshow.' }
    : pool.isError && !photos
      ? status(pool.error) === 404
        ? { text: 'This album was not found.' }
        : {
            text: status(pool.error) === 429 ? 'Too many requests. Try again in one minute.' : 'Could not load the photos.',
            onRetry: () => void pool.refetch(),
          }
      : photos && photos.length < MIN_SLIDESHOW_PHOTOS
        ? { text: `The slideshow needs ${MIN_SLIDESHOW_PHOTOS} photos or more.` }
        : failure
          ? {
              text: FAILURES[failure],
              onRetry: () => {
                setFailure(null);
                setAttempt((n) => n + 1);
              },
            }
          : null;

  const closing = { label: 'Close slideshow', onClick: close };

  return (
    <ShowDialog label="Slideshow" title={title} onClose={close}>
      {problem ? (
        <ShowNotice
          text={problem.text}
          actions={problem.onRetry ? [{ label: 'Retry', onClick: problem.onRetry }] : []}
          close={closing}
        />
      ) : photos && !me.loading ? (
        <SlideshowShow key={`${attempt}:${name}`} album={name} pool={photos} viewer={me.email} onClose={close} onError={fail} />
      ) : (
        <ShowLoading label="Loading the slideshow" close={closing} />
      )}
    </ShowDialog>
  );
}
