import { ActionIcon, Badge, Button, Group, Select, SegmentedControl, Stack, Text, TextInput, UnstyledButton, VisuallyHidden } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { MdDelete, MdExpandMore } from 'react-icons/md';
import { moveStop, moveStopTo, removeStop, renameStop, setLegMode, setLegSeconds, setStopSeconds, togglePick } from '../../journey/edit';
import { fmtWhen, legLine } from '../../journey/format';
import { fmtKm } from '../../journey/overlay';
import { candidates } from '../../journey/stops';
import { LEG_OVERRIDES, STOP_OVERRIDES } from '../../journey/timeline';
import { MAX_PICKS, type AlbumPlace, type JourneyAlbumPhotos, type JourneyData, type JourneyLeg, type JourneyPhoto, type JourneyStop, type LegMode, type LngLat } from '../../journey/types';
import { thumbUrl } from '../../journey/thumb';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { AlbumPhotos } from './AlbumPhotos';
import { PhotoLightbox } from './PhotoLightbox';
import { PlaceFinder } from './PlaceFinder';

type Edit = (fn: (d: JourneyData) => JourneyData) => void;

const timeData = (values: readonly number[]) => [{ value: 'auto', label: 'Auto' }, ...values.map((v) => ({ value: String(v), label: `${v} s` }))];
const pos = (s: JourneyStop): LngLat | null => (s.lat === null || s.lon === null ? null : [s.lon, s.lat]);

interface Choice {
  id: string;
  album: string;
  url: string;
}

/** A small map pin with the stop number, the same shape as the pins on the map. */
function StopPin({ n }: { n: number }) {
  return (
    <svg className="pdx-journey-pin" width="18" height="25" viewBox="0 0 24 34" aria-hidden="true">
      <path d="M12 33C12 33 1 19.5 1 11.5a11 11 0 0 1 22 0C23 19.5 12 33 12 33Z" fill="#ea4335" stroke="#a52714" strokeWidth="1.5" />
      <text x="12" y="15.5" textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff">
        {n}
      </text>
    </svg>
  );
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
  return useMemo(
    () =>
      (q.data ?? []).flatMap((p) => {
        const url = p.thumbnailUrl ? workerApiClient.thumbnailUrl(p) : p.contentHash ? thumbUrl(p.contentHash) : null;
        return url && name ? [{ id: p.id, album: name, url }] : [];
      }),
    [q.data, name],
  );
}

const DOCK = 44;
const DOCK_GROWTH = 56;
const DOCK_REACH = 130;

/** Scales the thumbs near the pointer, like the Mac Dock. Only `transform` changes, so the layout stays. */
function dock(e: ReactPointerEvent<HTMLDivElement>) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  for (const el of e.currentTarget.querySelectorAll<HTMLElement>('[data-dock]')) {
    const r = el.getBoundingClientRect();
    const d = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
    const scale = (DOCK + DOCK_GROWTH * Math.max(0, 1 - d / DOCK_REACH)) / DOCK;
    el.style.transform = scale > 1 ? `scale(${scale.toFixed(3)})` : '';
    el.style.zIndex = scale > 1 ? String(Math.round(scale * 10)) : '';
  }
}

function undock(e: ReactPointerEvent<HTMLDivElement>) {
  for (const el of e.currentTarget.querySelectorAll<HTMLElement>('[data-dock]')) {
    el.style.transform = '';
    el.style.zIndex = '';
  }
}

/**
 * The photos of a stop as a Dock strip. A click opens the large preview, where the stop picks a photo. "All photos"
 * opens every photo of `album`, so any photo of the album can be a pick.
 */
function StopPhotos({ stop, album, choices, urls, onChange, onPhotos }: { stop: JourneyStop; album: string | null; choices: Choice[]; urls: Record<string, string>; onChange: Edit; onPhotos: (c: Choice[]) => void }) {
  // The open photo, and the list at the time it opened: a pick or a removal does not change the list under the preview.
  const [view, setView] = useState<{ list: Choice[]; id: string } | null>(null);
  const [browse, setBrowse] = useState(false);
  // Picks first, so a pick that is not among the best still shows.
  const all = useMemo(() => {
    const picked = stop.picks.filter((p) => !choices.some((c) => c.id === p.photoId)).map((p) => ({ id: p.photoId, album: p.album, url: urls[p.photoId] ?? '' }));
    return [...picked, ...choices];
  }, [stop.picks, choices, urls]);
  const picks = stop.picks.map((p) => p.photoId);
  // The header sits in the room that the Dock keeps above the thumbs for their growth.
  const header = (
    <Group gap="xs" className="pdx-journey-dock-label">
      <Text size="xs" c="dimmed">
        Photos
      </Text>
      <Text size="xs">{`Pick 1 or ${MAX_PICKS} (${picks.length} picked)`}</Text>
    </Group>
  );
  const allButton = album ? (
    <Button size="compact-xs" variant="subtle" onClick={() => setBrowse(true)} w="fit-content">
      All photos of the album
    </Button>
  ) : null;
  return (
    <Stack gap={4}>
      {all.length ? (
        <div className="pdx-journey-dock" onPointerMove={dock} onPointerLeave={undock}>
          {header}
          {all.map((c, i) => {
            const at = picks.indexOf(c.id);
            return (
              <UnstyledButton
                key={c.id}
                data-dock=""
                className="pdx-journey-dock-item"
                aria-label={`Photo ${i + 1} of ${all.length}${at >= 0 ? `, pick ${at + 1}` : ''}`}
                data-picked={at >= 0 || undefined}
                onClick={() => setView({ list: all, id: c.id })}
              >
                {c.url ? <img src={c.url} alt="" loading="lazy" /> : null}
                {at >= 0 && <span className="pdx-journey-pick-badge">{at + 1}</span>}
              </UnstyledButton>
            );
          })}
        </div>
      ) : (
        <>
          {header}
          <Text size="xs" c="dimmed">
            No photos to pick.
          </Text>
        </>
      )}
      {view && (
        <PhotoLightbox
          photos={view.list}
          index={Math.max(0, view.list.findIndex((c) => c.id === view.id))}
          picks={picks}
          onIndex={(i) => setView({ ...view, id: view.list[i].id })}
          onPick={(id) => {
            const c = view.list.find((x) => x.id === id);
            if (c) onChange((d) => togglePick(d, stop.id, { photoId: c.id, album: c.album }));
          }}
          onClose={() => setView(null)}
        />
      )}
      {allButton}
      {browse && album && (
        <AlbumPhotos
          album={album}
          picks={picks}
          onPick={(c) => {
            onPhotos([c]);
            onChange((d) => togglePick(d, stop.id, { photoId: c.id, album: c.album }));
          }}
          onClose={() => setBrowse(false)}
        />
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
      <StopPhotos stop={stop} album={album ?? stop.album ?? albumNames[0] ?? null} choices={choices} urls={urls} onChange={onChange} onPhotos={onPhotos} />
    </Stack>
  );
}

/** The leg to the next stop, inside the open row: mode, distance and time. */
function LegControls({ leg, index, placed, onChange }: { leg: JourneyLeg; index: number; placed: boolean; onChange: Edit }) {
  const distance = !placed ? 'needs both places' : !leg.line.length ? 'finding the route…' : `${leg.approx ? '~' : ''}${fmtKm(leg.km)}`;
  return (
    <Stack gap={4}>
      <Text size="xs" c="dimmed">
        To stop {index + 2}
      </Text>
      <Group gap="xs" wrap="wrap">
        <SegmentedControl
          size="xs"
          aria-label={`Mode of leg ${index + 1}`}
          value={leg.mode}
          onChange={(v) => onChange((d) => setLegMode(d, index, v as LegMode))}
          data={[
            { value: 'walk', label: 'Walk' },
            { value: 'car', label: 'Car' },
            { value: 'train', label: 'Train' },
            { value: 'flight', label: 'Flight' },
          ]}
        />
        <Text size="xs">{distance}</Text>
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
    </Stack>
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

/** The index of the row under the pointer, from the row boxes. */
function rowAt(list: HTMLElement | null, y: number): number | null {
  if (!list) return null;
  const rows = [...list.querySelectorAll<HTMLElement>('[data-stop-row]')];
  let best: number | null = null;
  rows.forEach((row, i) => {
    const r = row.getBoundingClientRect();
    if (y >= r.top) best = i;
  });
  return best;
}

/**
 * The stops in order. A closed row shows the pin number, the name, the album and time, the leg to the next stop and
 * the picked photos. An open row edits the name, place, time, photos and the leg. The grip moves a row (drag or
 * arrow keys).
 */
export function StopList({ data, albums, urls, selected, onSelect, onChange, onPlace, onSearchDown, onPhotos }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const [placing, setPlacing] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  // Tells a screen reader the new place of a stop after an arrow key move.
  const [moved, setMoved] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const baseId = useId();
  const albumNames = albums.map((a) => a.name);
  const byId = useMemo(() => {
    const m = new Map<string, JourneyPhoto>();
    for (const a of albums) for (const p of [...a.top, ...a.gps]) m.set(p.id, p);
    return m;
  }, [albums]);
  const dates = useMemo(() => new Map(albums.map((a) => [a.name, a.date])), [albums]);
  const last = data.stops.length - 1;
  return (
    <Stack gap={6} ref={list}>
      {data.stops.map((stop, i) => {
        const where = pos(stop);
        const near = where ?? (i > 0 ? pos(data.stops[i - 1]) : null);
        const isOpen = open === stop.id;
        const bodyId = `${baseId}-stop-${i}`;
        const choices: Choice[] =
          stop.kind === 'manual' ? [] : candidates(stop, albums, data.stops).map((p) => ({ id: p.id, album: stop.album ?? '', url: thumbUrl(p.contentHash) }));
        const first = stop.picks[0] ? byId.get(stop.picks[0].photoId) : undefined;
        const when = fmtWhen(first?.dateTime ?? (stop.album ? (dates.get(stop.album) ?? null) : null));
        const meta = [stop.kind === 'manual' ? 'manual' : stop.album, when].filter(Boolean).join(' · ');
        const leg = i < last ? data.legs[i] : undefined;
        const line = leg ? legLine(leg, data.pace, !!where && !!pos(data.stops[i + 1])) : null;
        const thumbOf = (id: string) => urls[id] ?? (byId.get(id) ? thumbUrl(byId.get(id)!.contentHash) : '');
        return (
          <div
            key={stop.id}
            data-stop-row=""
            className="pdx-journey-stop"
            data-open={isOpen || undefined}
            data-selected={selected === stop.id || undefined}
            data-dragging={dragging === stop.id || undefined}
            onFocusCapture={() => onSelect(stop.id)}
          >
            <div className="pdx-journey-stop-head">
              <button
                type="button"
                className="pdx-journey-grip"
                aria-label={`Move ${stop.name}. Use arrow keys to move.`}
                onKeyDown={(e) => {
                  const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
                  if (!step) return;
                  e.preventDefault();
                  const to = i + step;
                  if (to < 0 || to > last) return;
                  onChange((d) => moveStop(d, d.stops.findIndex((s) => s.id === stop.id), step));
                  setMoved(`${stop.name} moved to stop ${to + 1} of ${last + 1}`);
                }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  setDragging(stop.id);
                }}
                onPointerUp={(e) => {
                  if (dragging !== stop.id) return;
                  const to = rowAt(list.current, e.clientY);
                  if (to !== null) onChange((d) => moveStopTo(d, d.stops.findIndex((s) => s.id === stop.id), to));
                }}
                onLostPointerCapture={() => setDragging(null)}
              >
                ⠿
              </button>
              <UnstyledButton
                className="pdx-journey-stop-toggle"
                aria-expanded={isOpen}
                aria-controls={bodyId}
                onClick={() => {
                  setOpen(isOpen ? null : stop.id);
                  onSelect(stop.id);
                }}
              >
                <StopPin n={i + 1} />
                <span className="pdx-journey-stop-text">
                  <Text size="sm" fw={600} truncate component="span" display="block">
                    {stop.name}
                  </Text>
                  <Text size="xs" c="dimmed" truncate component="span" display="block">
                    {meta}
                  </Text>
                  {!where && (
                    <Badge size="xs" color="orange" component="span">
                      needs a place
                    </Badge>
                  )}
                  {!isOpen && (
                    <Text size="xs" c={line?.retry ? 'yellow.7' : 'dimmed'} component="span" display="block">
                      {line ? line.text : 'Last stop'}
                    </Text>
                  )}
                </span>
                {!isOpen && stop.picks.length > 0 && (
                  <span className="pdx-journey-stop-thumbs" aria-hidden="true">
                    {stop.picks.map((p) => (thumbOf(p.photoId) ? <img key={p.photoId} src={thumbOf(p.photoId)} alt="" /> : <span key={p.photoId} />))}
                  </span>
                )}
                <MdExpandMore className="pdx-journey-chevron" aria-hidden="true" />
              </UnstyledButton>
            </div>
            {isOpen && (
              <Stack id={bodyId} gap="xs" className="pdx-journey-stop-body">
                <Group gap={6} wrap="nowrap">
                  <TextInput size="xs" aria-label="Stop name" value={stop.name} onChange={(e) => { const name = e.currentTarget.value; onChange((d) => renameStop(d, stop.id, name)); }} style={{ flex: 1 }} />
                  <ActionIcon variant="subtle" color="red" aria-label={`Delete stop ${stop.name}`} onClick={() => onChange((d) => removeStop(d, stop.id))}>
                    <MdDelete />
                  </ActionIcon>
                </Group>
                <Group gap="xs">
                  <Text size="xs" c="dimmed">
                    Place
                  </Text>
                  <Text size="xs">{where ? `📍 ${where[1].toFixed(4)}, ${where[0].toFixed(4)} (${stop.kind === 'gps' ? 'GPS' : stop.kind})` : 'not set'}</Text>
                  <Button size="compact-xs" variant="subtle" aria-label={`${where ? 'Change' : 'Set'} place of ${stop.name}`} onClick={() => setPlacing(placing === stop.id ? null : stop.id)}>
                    {where ? 'Change' : 'Set place'}
                  </Button>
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
                <Group gap="xs">
                  <Text size="xs" c="dimmed">
                    Time here
                  </Text>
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
                {stop.kind === 'manual' ? (
                  <ManualPhotos stop={stop} albumNames={albumNames} urls={urls} onChange={onChange} onPhotos={onPhotos} />
                ) : (
                  <StopPhotos stop={stop} album={stop.album} choices={choices} urls={urls} onChange={onChange} onPhotos={onPhotos} />
                )}
                {leg && <LegControls leg={leg} index={i} placed={!!where && !!pos(data.stops[i + 1])} onChange={onChange} />}
              </Stack>
            )}
          </div>
        );
      })}
      <VisuallyHidden role="status">{moved}</VisuallyHidden>
    </Stack>
  );
}
