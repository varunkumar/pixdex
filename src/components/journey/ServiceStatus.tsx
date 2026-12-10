import { Button, Group, Text } from '@mantine/core';
import type { StyleProvider } from '../../journey/services';

const MAP_NAMES: Record<StyleProvider, string> = {
  openfreemap: 'OpenFreeMap',
  versatiles: 'VersaTiles',
  plain: 'plain background (tile servers not reachable)',
};

interface Props {
  map: StyleProvider | null;
  approx: number;
  searchDown: boolean;
  onRetry: () => void;
}

/** The small status line of the outside services, and "Retry routes" when a leg has an approximate line. */
export function ServiceStatus({ map, approx, searchDown, onRetry }: Props) {
  const parts = [
    `Map: ${map ? MAP_NAMES[map] : 'loading'}`,
    `Routes: ${approx ? `${approx} approximate` : 'OK'}`,
    ...(searchDown ? ['Search: not reachable'] : []),
  ];
  return (
    <Group gap="xs">
      <Text size="xs" c="dimmed">
        {parts.join(' · ')}
      </Text>
      {approx > 0 && (
        <Button size="compact-xs" variant="light" onClick={onRetry}>
          Retry routes
        </Button>
      )}
    </Group>
  );
}
