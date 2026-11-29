import { Group, Loader, Stack, Text, VisuallyHidden } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MdClose, MdRefresh } from 'react-icons/md';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { visibleData } from '../../galaxy/model';
import { useMe } from '../../hooks/useMe';
import { usePageTitle } from '../../hooks/usePageTitle';
import { hasWebGpu } from '../../mosaic/support';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { personOptions } from '../../services/peopleKeys';
import { Control } from '../mosaic/MosaicControls';
import { keepOpen } from '../mosaic/keepOpen';
import GalaxyShow from './GalaxyShow';

const TITLE = 'People Galaxy';
const isLimited = (error: unknown) => (error as { status?: number } | null)?.status === 429;

/** A message in the middle of the dark page. */
const Notice = ({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) => (
  <Stack className="pdx-mosaic-notice" align="center" justify="center">
    <Text role="alert">{children}</Text>
    {onRetry && (
      <Control label="Retry" onClick={onRetry}>
        <MdRefresh size={28} />
      </Control>
    )}
  </Stack>
);

/** The full-screen galaxy of the people who the viewer can see. `person=` selects one at the start. */
export default function GalaxyPage() {
  usePageTitle(TITLE);
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const me = useMe();
  const [supported] = useState(hasWebGpu);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const peopleQuery = useQuery({ queryKey: ['people'], queryFn: () => workerApiClient.getPeople() });
  const galaxy = useQuery({
    queryKey: ['galaxy', me.email],
    queryFn: () => workerApiClient.getGalaxy(),
    enabled: supported && !me.loading,
    // The server keeps it for the day, so one request serves the visit.
    staleTime: Infinity,
    retry: false,
  });
  const people = peopleQuery.data;
  // The cache can hold a person who is deleted or no longer shared: the people list decides.
  const data = useMemo(
    () => (people && galaxy.data ? visibleData(galaxy.data, new Set(people.map((p) => p.id))) : null),
    [people, galaxy.data]
  );
  const names = useMemo(() => new Map(personOptions(people ?? []).map((o) => [o.value, o.label])), [people]);
  const nameOf = useCallback((id: string) => names.get(id) ?? '', [names]);
  const asked = searchParams.get('person');
  const initial = data?.people.some((p) => p.id === asked) ? asked : null;

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.focus();
    return () => element.close();
  }, []);

  const close = () => {
    // Back keeps the state of the page that opened the galaxy.
    if ((location.state as { fromApp?: boolean } | null)?.fromApp) navigate(-1);
    else navigate('/people', { replace: true });
  };
  const fail = useCallback(() => setFailed(true), []);

  const error = peopleQuery.error ?? galaxy.error;
  const problem = !supported
    ? { text: 'This browser cannot show the galaxy.' }
    : error && !data
      ? {
          text: isLimited(error) ? 'Too many requests. Try again in one minute.' : 'Could not load the galaxy.',
          onRetry: () => void (peopleQuery.error ? peopleQuery.refetch() : galaxy.refetch()),
        }
      : data && data.people.length < 2
        ? { text: 'The galaxy needs 2 or more people with 5 photos each.' }
        : failed
          ? {
              text: 'The galaxy cannot show on this device.',
              onRetry: () => {
                setFailed(false);
                setAttempt((n) => n + 1);
              },
            }
          : null;

  const closeOnly = (
    <Group className="pdx-mosaic-toolbar">
      <Control label="Close galaxy" onClick={close}>
        <MdClose size={26} />
      </Control>
    </Group>
  );

  return (
    <dialog
      ref={dialog}
      className="pdx-mosaic"
      aria-label={TITLE}
      tabIndex={-1}
      onClose={keepOpen}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <VisuallyHidden>
        <h1>{TITLE}</h1>
      </VisuallyHidden>
      {problem ? (
        <>
          <Notice onRetry={problem.onRetry}>{problem.text}</Notice>
          {closeOnly}
        </>
      ) : data && !me.loading ? (
        <GalaxyShow
          key={attempt}
          data={data}
          people={people!}
          nameOf={nameOf}
          viewer={me.email}
          initial={initial}
          onClose={close}
          onError={fail}
        />
      ) : (
        <>
          <Stack className="pdx-mosaic-notice" align="center" justify="center">
            <Loader color="gray" aria-label="Loading the galaxy" />
          </Stack>
          {closeOnly}
        </>
      )}
    </dialog>
  );
}
