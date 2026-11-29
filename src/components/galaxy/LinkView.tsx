import { Group, Loader, Text, Title, UnstyledButton } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactElement } from 'react';
import { MdClose, MdGridView, MdRefresh } from 'react-icons/md';
import { tileSlots } from '../../galaxy/unfold';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { Control } from '../mosaic/MosaicControls';
import type { Picked } from '../mosaic/MosaicStage';

const windowSize = () => ({ width: window.innerWidth, height: window.innerHeight });

/** The selected link: photos of the two people between their faces, and a card with the count. */
export default function LinkView(props: {
  viewer: string | null;
  /** The person with fewer photos comes first: the server starts its search there. */
  ask: [string, string];
  title: string;
  photos: number;
  /** The first year with a shared photo, or null. */
  since: number | null;
  /** The show rests on one year, but the link shows every year. */
  allYears: boolean;
  onPick: (picked: Picked) => void;
  onSeeAll: () => void;
  onClose: () => void;
}): ReactElement {
  const [a, b] = props.ask;
  const query = useQuery({
    queryKey: ['together', props.viewer, a, b],
    queryFn: () => workerApiClient.getTogether(a, b),
    // Each link asks once in a visit.
    staleTime: Infinity,
    retry: false,
  });
  const [size, setSize] = useState(windowSize);
  useEffect(() => {
    const measure = () => setSize(windowSize());
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  const photos = query.data?.photos ?? [];
  const slots = tileSlots(size.width, size.height, photos.length);
  const limited = (query.error as { status?: number } | null)?.status === 429;
  const count = `${props.photos} photos together${props.since === null ? '' : `, since ${props.since}`}`;

  return (
    <>
      {photos.map((photo, i) => {
        const { x, y, size: side } = slots[i];
        return (
          <UnstyledButton
            key={photo.id}
            className="pdx-galaxy-tile"
            aria-label={photo.year === null ? `Photo ${i + 1}` : `Photo of ${photo.year}`}
            style={{ left: x, top: y, width: side, height: side, animationDelay: `${i * 50}ms` }}
            onClick={() => props.onPick({ photo, x, y, size: side })}
          >
            <img src={workerApiClient.thumbnailUrl(photo)} alt="" />
            {photo.year !== null && <span aria-hidden>{photo.year}</span>}
          </UnstyledButton>
        );
      })}
      <Group className="pdx-galaxy-card" justify="space-between" wrap="nowrap" gap="xs">
        <div aria-live="polite">
          <Title order={2} size="h5">
            {props.title}
          </Title>
          <Text size="xs" c="gray.4">
            {count}
            {props.allYears ? ' (all years)' : ''}
          </Text>
          {query.isError && (
            <Text role="alert" size="xs" c="red.4">
              {limited ? 'Too many requests. Try again in one minute.' : 'Could not load the photos.'}
            </Text>
          )}
        </div>
        <Group gap={0} wrap="nowrap">
          {query.isPending && <Loader size="sm" color="gray" aria-label="Loading the photos" />}
          {query.isError && (
            <Control label="Retry" onClick={() => void query.refetch()}>
              <MdRefresh size={24} />
            </Control>
          )}
          <Control label="See all" onClick={props.onSeeAll}>
            <MdGridView size={22} />
          </Control>
          <Control label="Close link" onClick={props.onClose}>
            <MdClose size={22} />
          </Control>
        </Group>
      </Group>
    </>
  );
}
