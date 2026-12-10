import { Text } from '@mantine/core';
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
}

/** The small status line of the outside services. The editor tries approximate routes again in the background. */
export function ServiceStatus({ map, approx, searchDown }: Props) {
  const parts = [
    `Map: ${map ? MAP_NAMES[map] : 'loading'}`,
    `Routes: ${approx ? `${approx} approximate` : 'OK'}`,
    ...(searchDown ? ['Search: not reachable'] : []),
  ];
  return (
    <Text size="xs" c="dimmed">
      {parts.join(' · ')}
    </Text>
  );
}
