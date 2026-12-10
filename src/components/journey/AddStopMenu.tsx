import { Button, Menu, Stack, Text } from '@mantine/core';
import { MdSearch } from 'react-icons/md';
import type { Spot } from '../../journey/stops';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2012-06-23T09:12:00" gives "23 Jun 2012, 09:12". The camera time has no zone, so it is not converted. */
function when(iso: string | null): string | null {
  const m = iso && /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(iso);
  if (!m) return null;
  const day = `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  return m[4] ? `${day}, ${m[4]}:${m[5]}` : day;
}

interface Props {
  spots: Spot[];
  urls: Record<string, string>;
  onSpot: (spot: Spot) => void;
  onEmpty: () => void;
}

/** "Add stop": the GPS spots that are not in the journey, in time order, then an empty stop. */
export function AddStopMenu({ spots, urls, onSpot, onEmpty }: Props) {
  return (
    <Menu position="bottom-end" width={340} shadow="md" withinPortal>
      <Menu.Target>
        <Button size="compact-sm" variant="light">
          Add stop
        </Button>
      </Menu.Target>
      <Menu.Dropdown mah={420} style={{ overflowY: 'auto' }}>
        {spots.length > 0 && <Menu.Label>GPS spots not in the journey · in time order</Menu.Label>}
        {spots.map((s) => {
          const url = s.thumb ? urls[s.thumb.id] : undefined;
          const meta = [s.album, when(s.time), `${s.count} ${s.count === 1 ? 'photo' : 'photos'}`].filter(Boolean).join(' · ');
          return (
            <Menu.Item
              key={s.stop.id}
              onClick={() => onSpot(s)}
              leftSection={url ? <img src={url} alt="" width={36} height={36} className="pdx-journey-spot-thumb" /> : <span className="pdx-journey-spot-thumb" />}
            >
              <Stack gap={0}>
                <Text size="sm" fw={500} lineClamp={1}>
                  {s.stop.name}
                </Text>
                <Text size="xs" c="dimmed" lineClamp={1}>
                  {meta}
                </Text>
              </Stack>
            </Menu.Item>
          );
        })}
        {spots.length > 0 && <Menu.Divider />}
        <Menu.Item onClick={onEmpty} leftSection={<MdSearch size={20} aria-hidden />}>
          <Stack gap={0}>
            <Text size="sm" fw={500}>
              Empty stop
            </Text>
            <Text size="xs" c="dimmed">
              Search a place or drop a pin, pick photos
            </Text>
          </Stack>
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
