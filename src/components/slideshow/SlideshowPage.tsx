import { Button, Group, Loader, Stack, Text, VisuallyHidden } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { MdClose } from 'react-icons/md';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useMe } from '../../hooks/useMe';
import { usePageTitle } from '../../hooks/usePageTitle';
import { hasWebGpu } from '../../mosaic/support';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { MIN_SLIDESHOW_PHOTOS } from '../../slideshow/timeline';
import { keepOpen } from '../mosaic/keepOpen';
import { Control } from '../mosaic/MosaicControls';
import SlideshowShow from './SlideshowShow';

type Failure = 'pictures' | 'device';
const FAILURES: Record<Failure, string> = {
  device: 'The slideshow cannot show on this device.',
  pictures: 'The photos did not load.',
};
const status = (error: unknown) => (error as { status?: number } | null)?.status;

/** A message in the middle of the dark page. */
const Notice = ({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) => (
  <Stack className="pdx-mosaic-notice" align="center" justify="center">
    <Text role="alert">{children}</Text>
    {onRetry && <Button onClick={onRetry}>Retry</Button>}
  </Stack>
);

/** The full-screen slideshow of one album. */
export default function SlideshowPage() {
  const { name = '' } = useParams();
  const title = `Slideshow of ${name}`;
  usePageTitle(title);
  const navigate = useNavigate();
  const location = useLocation();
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

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.focus();
    return () => element.close();
  }, []);

  const close = () => {
    // Back keeps the state of the album page, if the viewer came from there.
    if ((location.state as { fromApp?: boolean } | null)?.fromApp) navigate(-1);
    else navigate(`/albums/${encodeURIComponent(name)}`, { replace: true });
  };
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

  const closeOnly = (
    <Group className="pdx-mosaic-toolbar">
      <Control label="Close slideshow" onClick={close}>
        <MdClose size={26} />
      </Control>
    </Group>
  );

  return (
    <dialog
      ref={dialog}
      className="pdx-mosaic"
      aria-label="Slideshow"
      tabIndex={-1}
      onClose={keepOpen}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <VisuallyHidden>
        <h1>{title}</h1>
      </VisuallyHidden>
      {problem ? (
        <>
          <Notice onRetry={problem.onRetry}>{problem.text}</Notice>
          {closeOnly}
        </>
      ) : photos && !me.loading ? (
        <SlideshowShow key={`${attempt}:${name}`} album={name} pool={photos} viewer={me.email} onClose={close} onError={fail} />
      ) : (
        <>
          <Stack className="pdx-mosaic-notice" align="center" justify="center">
            <Loader color="gray" aria-label="Loading the slideshow" />
          </Stack>
          {closeOnly}
        </>
      )}
    </dialog>
  );
}
