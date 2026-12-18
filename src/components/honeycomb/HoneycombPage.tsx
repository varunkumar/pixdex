import { Button, Group, Stack, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { usePageTitle } from '../../hooks/usePageTitle';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import BackLink from '../BackLink';
import PageLoading from '../PageLoading';
import Honeycomb from './Honeycomb';

/**
 * `/species/honeycomb`: random species. `/species/:name/honeycomb`: guess the album of one species. There is no setup
 * screen. Each visit and each "Play again" asks for new rounds, so nothing is kept.
 */
export default function HoneycombPage() {
  usePageTitle('Honeycomb');
  const { name } = useParams();
  const mode = name ? 'album' : 'species';
  const back = name ? `/species/${encodeURIComponent(name)}` : '/species';
  const query = useQuery({
    queryKey: ['honeycomb', name ?? 'random'],
    queryFn: () => workerApiClient.honeycombRounds(name),
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  if (query.isPending || query.isRefetching) return <PageLoading label="Loading Honeycomb" />;
  const backLabel = mode === 'album' ? 'This species' : 'All species';
  if (query.isError) {
    return (
      <Stack gap="sm" align="flex-start">
        <BackLink to={back}>{backLabel}</BackLink>
        <Text c="red">Could not load the game.</Text>
        <Button variant="light" onClick={() => void query.refetch()}>
          Retry
        </Button>
      </Stack>
    );
  }
  if (query.data.length === 0) {
    return (
      <Stack gap="sm">
        <BackLink to={back}>{backLabel}</BackLink>
        <Group>
          <Text c="dimmed">Not enough photos to play yet.</Text>
        </Group>
      </Stack>
    );
  }
  return <Honeycomb key={query.dataUpdatedAt} rounds={query.data} mode={mode} back={back} again={() => void query.refetch()} />;
}
