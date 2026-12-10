import { ActionIcon, Alert, Anchor, Button, Group, Select, Stack, Text, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { MdDelete } from 'react-icons/md';
import { Link, useNavigate } from 'react-router-dom';
import { blankJourney } from '../../journey/stops';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import InlineConfirm from '../InlineConfirm';
import PageLoading from '../PageLoading';

const JOURNEYS_KEY = ['journeys'] as const;
const failed = (what: string) => (err: unknown) =>
  notifications.show({ color: 'red', message: `Could not ${what}. ${err instanceof Error ? err.message : ''}` });

/** "New journey": pick the first album, then the editor opens. More albums can be added there. */
function NewJourney() {
  const navigate = useNavigate();
  const [album, setAlbum] = useState<string | null>(null);
  const albums = useQuery({ queryKey: ['albums', 'names'], queryFn: () => workerApiClient.getAlbums() });
  const create = useMutation({
    mutationFn: (name: string) => workerApiClient.createJourney(blankJourney([name])),
    onSuccess: (id) => navigate(`/journeys/${encodeURIComponent(id)}`),
    onError: failed('create the journey'),
  });
  return (
    <Group align="end">
      <Select
        label="Album"
        placeholder="Pick an album"
        searchable
        data={albums.data ?? []}
        value={album}
        onChange={setAlbum}
        w={280}
        nothingFoundMessage="No album"
      />
      {album && (
        <Button loading={create.isPending} onClick={() => create.mutate(album)}>
          Create
        </Button>
      )}
    </Group>
  );
}

/** The caller's saved journeys: open, delete, or start a new one. */
export default function JourneysPage() {
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const journeys = useQuery({ queryKey: JOURNEYS_KEY, queryFn: () => workerApiClient.listJourneys() });
  const remove = useMutation({
    mutationFn: (id: string) => workerApiClient.deleteJourney(id),
    onSuccess: () => {
      setAsking(null);
      void queryClient.invalidateQueries({ queryKey: JOURNEYS_KEY });
    },
    onError: failed('delete the journey'),
  });

  if (journeys.isPending) return <PageLoading label="Loading journeys" />;
  return (
    <Stack gap="md">
      <Group justify="space-between">
        <Title order={1} size="h2">
          Journeys
        </Title>
        {!adding && <Button onClick={() => setAdding(true)}>New journey</Button>}
      </Group>
      {adding && <NewJourney />}
      {journeys.isError && <Alert color="red">Could not load journeys.</Alert>}
      {journeys.data?.length === 0 && (
        <Text c="dimmed">No journeys yet. Make one here, or from the slideshow menu of an album.</Text>
      )}
      {journeys.data?.map((j) => (
        <Group key={j.id} justify="space-between" wrap="nowrap">
          <Stack gap={0} style={{ minWidth: 0 }}>
            <Anchor component={Link} to={`/journeys/${encodeURIComponent(j.id)}`} fw={500}>
              {j.title}
            </Anchor>
            <Text size="sm" c="dimmed" truncate>
              {j.albums.join(', ')}
            </Text>
          </Stack>
          {asking === j.id ? (
            <InlineConfirm
              message="Delete this journey?"
              confirmLabel="Delete"
              loading={remove.isPending}
              onConfirm={() => remove.mutate(j.id)}
              onCancel={() => setAsking(null)}
            />
          ) : (
            <ActionIcon variant="subtle" color="red" aria-label={`Delete ${j.title}`} onClick={() => setAsking(j.id)}>
              <MdDelete size={18} />
            </ActionIcon>
          )}
        </Group>
      ))}
    </Stack>
  );
}
