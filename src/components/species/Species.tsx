import { ActionIcon, Button, Group, SimpleGrid, Stack, Text, TextInput, Title, Tooltip } from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { MdQuiz } from 'react-icons/md';
import { TbPhoto } from 'react-icons/tb';
import { Link } from 'react-router-dom';
import { useRememberAddress } from '../../hooks/useLastAddress';
import { PAGE_SIZES, useListParams } from '../../hooks/useListParams';
import { usePageTitle } from '../../hooks/usePageTitle';
import { hasWebGl } from '../../mosaic/support';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import ListPagination from '../ListPagination';
import PageLoading from '../PageLoading';
import SortIcons from '../SortIcons';
import SpeciesCard from './SpeciesCard';

const SORT_OPTIONS = [
  { value: 'name', label: 'Alphabetical', text: 'A-Z' },
  { value: 'count', label: 'Most photos', icon: TbPhoto },
] as const;

type SortValue = (typeof SORT_OPTIONS)[number]['value'];

/** The species of the visible photos, like People. The play button opens a random Honeycomb game. */
const Species = () => {
  useRememberAddress();
  usePageTitle('Species');
  const { params, page, size, offset, update } = useListParams(24);
  const sort: SortValue = SORT_OPTIONS.find((o) => o.value === params.get('sort'))?.value ?? 'name';
  const q = params.get('q') ?? '';
  const [text, setText] = useState(q);

  // The box types at once, the address follows after a short pause: one request for each pause, not each key.
  useEffect(() => {
    if (text.trim() === q) return;
    const timer = setTimeout(() => update({ q: text.trim() }, { resetPage: true, replace: true }), 250);
    return () => clearTimeout(timer);
  }, [text, q, update]);

  const query = useQuery({
    queryKey: ['species', sort, q, size, offset],
    queryFn: () => workerApiClient.listSpecies({ sort, q, limit: size, offset }),
    placeholderData: keepPreviousData,
    staleTime: 60000,
  });
  const species = query.data?.species ?? [];
  const total = query.data?.total ?? 0;

  const onPage = useCallback((p: number, replace?: boolean) => update({ page: p }, { replace }), [update]);

  return (
    <Stack gap="lg">
      <Group justify="space-between" wrap="nowrap">
        <Title order={1} size="h2">
          Species
        </Title>
        {hasWebGl() && total > 0 && (
          <Tooltip label="Play Honeycomb">
            <ActionIcon
              component={Link}
              to="/species/honeycomb"
              state={{ fromApp: true }}
              size="lg"
              variant="light"
              aria-label="Play Honeycomb"
            >
              <MdQuiz size={20} />
            </ActionIcon>
          </Tooltip>
        )}
      </Group>

      <Group justify="space-between" wrap="nowrap" align="flex-end">
        <TextInput
          aria-label="Search species"
          placeholder="Search species"
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          maw={320}
          style={{ flex: 1 }}
        />
        <SortIcons
          label="Sort species"
          options={[...SORT_OPTIONS]}
          value={sort}
          onChange={(value) => update({ sort: value === 'name' ? null : value }, { resetPage: true })}
        />
      </Group>

      {query.isError && (
        <Group gap="sm">
          <Text c="red">Could not load species.</Text>
          <Button size="xs" variant="light" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </Group>
      )}
      {query.isPending && <PageLoading label="Loading species" />}
      {query.isSuccess && total === 0 && (
        <Text c="dimmed">{q ? 'No species match.' : 'No species yet. Index some photos and the animals will appear here.'}</Text>
      )}

      {species.length > 0 && (
        <>
          <SimpleGrid cols={{ base: 2, sm: 4, lg: 6 }} spacing="md">
            {species.map((s, i) => (
              <SpeciesCard key={s.scientific} species={s} eager={i < 4} />
            ))}
          </SimpleGrid>
          <ListPagination
            page={page}
            size={size}
            total={total}
            settled={!query.isPlaceholderData}
            sizes={PAGE_SIZES}
            onPage={onPage}
            onSize={(s) => update({ size: s }, { resetPage: true })}
          />
        </>
      )}
    </Stack>
  );
};

export default Species;
