import { Card, Image, Stack, Text, UnstyledButton } from '@mantine/core';
import { Link } from 'react-router-dom';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import type { SpeciesSummary } from '../../types/api';

/** One species: its cover, common name and photo count. Links to the species page. */
const SpeciesCard = ({ species, eager = false }: { species: SpeciesSummary; eager?: boolean }) => (
  <UnstyledButton component={Link} to={`/species/${encodeURIComponent(species.scientific)}`} aria-label={species.common}>
    <Card withBorder padding="sm">
      <Stack gap={6} align="center">
        <Image
          src={workerApiClient.thumbnailUrl(species.cover)}
          alt=""
          w={112}
          h={112}
          radius="md"
          fit="cover"
          loading={eager ? undefined : 'lazy'}
        />
        <Text fw={600} ta="center" lineClamp={1}>
          {species.common}
        </Text>
        <Text size="xs" c="dimmed">
          {species.photoCount} {species.photoCount === 1 ? 'photo' : 'photos'}
        </Text>
      </Stack>
    </Card>
  </UnstyledButton>
);

export default SpeciesCard;
