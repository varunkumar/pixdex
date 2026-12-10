import { ActionIcon, Badge, Button, Card, Group, Image, Select, SegmentedControl, Stack, Text, TextInput, UnstyledButton } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { MdArrowDownward, MdArrowUpward, MdDelete } from 'react-icons/md';
import { moveStop, removeStop, renameStop, setLegMode, setLegSeconds, setStopSeconds, togglePick } from '../../journey/edit';
import { fmtKm } from '../../journey/overlay';
import { candidates } from '../../journey/stops';
import { LEG_OVERRIDES, STOP_OVERRIDES } from '../../journey/timeline';
import { MAX_PICKS, type AlbumPlace, type JourneyAlbumPhotos, type JourneyData, type JourneyLeg, type JourneyStop, type LegMode, type LngLat } from '../../journey/types';
import { thumbUrl } from '../../journey/thumb';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { PlaceFinder } from './PlaceFinder';

type Edit = (fn: (d: JourneyData) => JourneyData) => void;

const timeData = (values: readonly number[]) => [{ value: 'auto', label: 'Auto' }, ...values.map((v) => ({ value: String(v), label: `${v} s` }))];
const pos = (s: JourneyStop): LngLat | null => (s.lat === null || s.lon === null ? null : [s.lon, s.lat]);

interface Choice {
  id: string;
  album: string;
  url: string;
}

/** The photos to pick for a manual stop: the best of one album (the search route sorted by rating). */
function useManualChoices(stop: JourneyStop, albumNames: string[], album: string | null): Choice[] {
  const name = album ?? stop.album ?? albumNames[0] ?? null;
  const q = useQuery({
    queryKey: ['journey-album-best', name],
    queryFn: () => workerApiClient.search({ album: name!, sort: 'rating', limit: 30 }),
    enabled: !!name,
    staleTime: 5 * 60_000,
  });
  return (q.data ?? []).flatMap((p) => {
    const url = p.thumbnailUrl ? workerApiClient.thumbnailUrl(p) : p.contentHash ? thumbUrl(p.contentHash) : null;
    return url && name ? [{ id: p.id, album: name, url }] : [];
  });
}

function PhotoChoices({ stop, choices, urls, onChange }: { stop: JourneyStop; choices: Choice[]; urls: Record<string, string>; onChange: Edit }) {
  const [refused, setRefused] = useState(false);
  // Picks first, so a pick that is not among the best still shows.
  const picked = stop.picks.filter((p) => !choices.some((c) => c.id === p.photoId)).map((p) => ({ id: p.photoId, album: p.album, url: urls[p.photoId] }));
  const all = [...picked, ...choices];
  if (!all.length) return <Text size="xs" c="dimmed">No photos to pick.</Text>;
  return (
    <Stack gap={4}>
      <Group gap={4}>
        {all.map((c) => {
          const on = stop.picks.some((p) => p.photoId === c.id);
          return (
            <UnstyledButton
              key={c.id}
              aria-label={`Photo ${c.id}`}
              aria-pressed={on}
              onClick={() => {
                let refusedNow = false;
                onChange((d) => {
                  const next = togglePick(d, stop.id, { photoId: c.id, album: c.album });
                  refusedNow = next === null;
                  return next ?? d;
                });
                setRefused(refusedNow);
              }}
              style={{ borderRadius: 6, outline: on ? '3px solid #e8202a' : '1px solid var(--mantine-color-default-border)', overflow: 'hidden' }}
            >
              {c.url ? <Image src={c.url} w={48} h={48} fit="cover" alt="" /> : <div style={{ width: 48, height: 48 }} />}
            </UnstyledButton>
          );
        })}
      </Group>
      {refused && (
        <Text size="xs" c="orange">
          {MAX_PICKS} photos at most
        </Text>
      )}
    </Stack>
  );
}

function ManualPhotos({ stop, albumNames, urls, onChange, onPhotos }: { stop: JourneyStop; albumNames: string[]; urls: Record<string, string>; onChange: Edit; onPhotos: (c: Choice[]) => void }) {
  const [album, setAlbum] = useState<string | null>(null);
  const choices = useManualChoices(stop, albumNames, album);
  useEffect(() => {
    if (choices.length) onPhotos(choices);
  }, [choices, onPhotos]);
  return (
    <Stack gap={4}>
      {albumNames.length > 1 && (
        <Select size="xs" label="Photos from" data={albumNames} value={album ?? stop.album ?? albumNames[0]} onChange={setAlbum} allowDeselect={false} w={220} />
      )}
      <PhotoChoices stop={stop} choices={choices} urls={urls} onChange={onChange} />
    </Stack>
  );
}

function LegRow({ leg, index, placed, onChange }: { leg: JourneyLeg; index: number; placed: boolean; onChange: Edit }) {
  const distance = !placed ? 'needs both places' : !leg.line.length ? 'finding the route…' : `${leg.approx ? '~' : ''}${fmtKm(leg.km)}`;
  return (
    <Group gap="xs" pl="lg" wrap="wrap">
      <SegmentedControl
        size="xs"
        aria-label={`Mode of leg ${index + 1}`}
        value={leg.mode}
        onChange={(v) => onChange((d) => setLegMode(d, index, v as LegMode))}
        data={[
          { value: 'walk', label: 'Walk' },
          { value: 'car', label: 'Car' },
          { value: 'flight', label: 'Flight' },
        ]}
      />
      <Text size="xs">{distance}</Text>
      {leg.approx && leg.line.length > 0 && (
        <Text size="xs" c="orange">
          approximate line
        </Text>
      )}
      <Select
        size="xs"
        w={90}
        aria-label={`Time of leg ${index + 1}`}
        data={timeData(LEG_OVERRIDES)}
        value={leg.seconds === null ? 'auto' : String(leg.seconds)}
        onChange={(v) => onChange((d) => setLegSeconds(d, index, !v || v === 'auto' ? null : Number(v)))}
        allowDeselect={false}
      />
    </Group>
  );
}

interface Props {
  data: JourneyData;
  albums: JourneyAlbumPhotos[];
  urls: Record<string, string>;
  selected: string | null;
  onSelect: (id: string) => void;
  onChange: Edit;
  onPlace: (stop: JourneyStop, place: AlbumPlace, alsoOnAlbum: boolean) => void;
  onSearchDown: (down: boolean) => void;
  onPhotos: (c: Choice[]) => void;
}

/** The stops in order, each with its place, photos and time, and the leg to the next stop. */
export function StopList({ data, albums, urls, selected, onSelect, onChange, onPlace, onSearchDown, onPhotos }: Props) {
  const [placing, setPlacing] = useState<string | null>(null);
  const albumNames = albums.map((a) => a.name);
  const last = data.stops.length - 1;
  return (
    <Stack gap="xs">
      {data.stops.map((stop, i) => {
        const where = pos(stop);
        const near = where ?? (i > 0 ? pos(data.stops[i - 1]) : null);
        const choices: Choice[] =
          stop.kind === 'manual' ? [] : candidates(stop, albums, data.stops).map((p) => ({ id: p.id, album: stop.album ?? '', url: thumbUrl(p.contentHash) }));
        return (
          <Stack key={stop.id} gap={6}>
            <Card withBorder p="xs" onFocusCapture={() => onSelect(stop.id)} onClick={() => onSelect(stop.id)} style={{ borderColor: selected === stop.id ? 'var(--mantine-color-blue-5)' : undefined }}>
              <Stack gap={6}>
                <Group gap={6} wrap="nowrap">
                  <Badge circle>{i + 1}</Badge>
                  <TextInput size="xs" aria-label="Stop name" value={stop.name} onChange={(e) => { const name = e.currentTarget.value; onChange((d) => renameStop(d, stop.id, name)); }} style={{ flex: 1 }} />
                  {i > 0 && (
                    <ActionIcon variant="subtle" aria-label={`Move ${stop.name} up`} onClick={() => onChange((d) => moveStop(d, i, -1))}>
                      <MdArrowUpward />
                    </ActionIcon>
                  )}
                  {i < last && (
                    <ActionIcon variant="subtle" aria-label={`Move ${stop.name} down`} onClick={() => onChange((d) => moveStop(d, i, 1))}>
                      <MdArrowDownward />
                    </ActionIcon>
                  )}
                  <ActionIcon variant="subtle" color="red" aria-label={`Remove ${stop.name}`} onClick={() => onChange((d) => removeStop(d, stop.id))}>
                    <MdDelete />
                  </ActionIcon>
                </Group>
                <Group gap="xs">
                  {stop.kind === 'manual' && <Badge size="xs" variant="light">manual</Badge>}
                  {stop.album && stop.kind !== 'manual' && <Text size="xs" c="dimmed">{stop.album}</Text>}
                  {!where && <Badge size="xs" color="orange">needs a place</Badge>}
                  <Button size="compact-xs" variant="subtle" aria-label={`${where ? 'Change' : 'Set'} place of ${stop.name}`} onClick={() => setPlacing(placing === stop.id ? null : stop.id)}>
                    {where ? 'Change place' : 'Set place'}
                  </Button>
                  <Select
                    size="xs"
                    w={90}
                    aria-label={`Time at ${stop.name}`}
                    data={timeData(STOP_OVERRIDES)}
                    value={stop.seconds === null ? 'auto' : String(stop.seconds)}
                    onChange={(v) => onChange((d) => setStopSeconds(d, stop.id, !v || v === 'auto' ? null : Number(v)))}
                    allowDeselect={false}
                  />
                </Group>
                {placing === stop.id && (
                  <PlaceFinder
                    initial={stop.kind === 'manual' ? stop.name : ''}
                    album={stop.kind === 'album' ? stop.album : null}
                    near={near}
                    onSearchDown={onSearchDown}
                    onPick={(place, also) => {
                      setPlacing(null);
                      onPlace(stop, place, also);
                    }}
                  />
                )}
                {stop.kind === 'manual' ? (
                  <ManualPhotos stop={stop} albumNames={albumNames} urls={urls} onChange={onChange} onPhotos={onPhotos} />
                ) : (
                  <PhotoChoices stop={stop} choices={choices} urls={urls} onChange={onChange} />
                )}
              </Stack>
            </Card>
            {i < last && data.legs[i] && <LegRow leg={data.legs[i]} index={i} placed={!!where && !!pos(data.stops[i + 1])} onChange={onChange} />}
          </Stack>
        );
      })}
    </Stack>
  );
}
