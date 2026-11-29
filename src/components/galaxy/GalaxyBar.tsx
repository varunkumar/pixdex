import { Stack, Text, UnstyledButton } from '@mantine/core';
import { useSyncExternalStore, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { MdPause, MdPeople, MdPlayArrow, MdTimer } from 'react-icons/md';
import { momentOf, YEAR_MAX_MS, YEAR_MIN_MS, yearStart } from '../../galaxy/timeline';
import type { Player } from '../../mosaic/player';
import { clock, duration, INTRO_MS } from '../../mosaic/timeline';
import type { SerializedFace } from '../../types/api';
import FaceTile from '../FaceTile';
import { Control } from '../mosaic/MosaicControls';
import { Panel } from '../mosaic/ShowControls';

/** The player of the galaxy: people, play, a timeline of the years, time and the given actions. */
export default function GalaxyBar(props: {
  player: Player;
  years: number[];
  yearMs: number;
  people: { id: string; name: string; photos: number; cover: SerializedFace | null }[];
  onSelect: (id: string) => void;
  onYearMs: (ms: number) => void;
  actions?: ReactNode;
}): ReactElement | null {
  const { player, years, yearMs } = props;
  const state = useSyncExternalStore(player.subscribe, player.get);
  if (!state.started) return null;
  const total = duration(1, state.holds);
  const moment = momentOf(state.t, years.length, yearMs);
  const named = moment.kind === 'year' ? String(years[moment.index]) : moment.kind === 'intro' ? 'Start' : 'All years';
  const scrub = (on: boolean) => () => player.setScrubbing(on, Date.now());
  /** One block for the intro, one for each year and one for the end. */
  const blocks = [0, ...Array.from({ length: years.length + 1 }, (_, i) => yearStart(i, yearMs))];

  return (
    <div className="pdx-mosaic-bar pdx-galaxy-bar">
      <Panel label="People" icon={<MdPeople size={24} />}>
        {(close) => (
          <Stack gap={4}>
            {props.people.map((person) => (
              <UnstyledButton
                key={person.id}
                className="pdx-mosaic-row"
                aria-label={`Show ${person.name}`}
                onClick={() => {
                  props.onSelect(person.id);
                  close();
                }}
              >
                {person.cover && (
                  <span aria-hidden>
                    <FaceTile face={{ ...person.cover, personName: null }} size={32} round />
                  </span>
                )}
                <span>
                  <Text size="sm">{person.name}</Text>
                  <Text size="xs" c="gray.5">
                    {person.photos} photos
                  </Text>
                </span>
              </UnstyledButton>
            ))}
          </Stack>
        )}
      </Panel>
      {/* Reduced motion has no show: the galaxy is the finished one. */}
      {!state.reduced && (
        <>
          <Control label={state.paused ? 'Play' : 'Pause'} onClick={() => player.toggle(Date.now())}>
            {state.paused ? <MdPlayArrow size={26} /> : <MdPause size={26} />}
          </Control>
          <div className="pdx-mosaic-timeline" style={{ '--played': `${(state.t / total) * 100}%` } as CSSProperties}>
            <div className="pdx-mosaic-blocks" aria-hidden>
              {blocks.map((start, i) => (
                <span key={start} style={{ flexGrow: (blocks[i + 1] ?? total) - start || INTRO_MS }} />
              ))}
            </div>
            <input
              type="range"
              aria-label="Timeline"
              aria-valuetext={`${named}, ${clock(state.t)} of ${clock(total)}`}
              min={0}
              max={total}
              step={1}
              value={Math.round(state.t)}
              onChange={(event) => player.seek(Number(event.currentTarget.value), Date.now())}
              onPointerDown={(event) => {
                // The end of the drag comes here, also outside the timeline.
                event.currentTarget.setPointerCapture?.(event.pointerId);
                player.setScrubbing(true, Date.now());
              }}
              onPointerUp={scrub(false)}
              onPointerCancel={scrub(false)}
              onLostPointerCapture={scrub(false)}
              // The left and right keys go to the previous and next year, as on the whole page.
              onKeyDown={(event) => {
                if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.preventDefault();
              }}
            />
          </div>
          <Text size="xs" c="gray.3" className="pdx-mosaic-time">
            {clock(state.t)} / {clock(total)}
          </Text>
        </>
      )}
      <div className="pdx-mosaic-actions">
        {!state.reduced && (
          <Panel label="Time for each year" icon={<MdTimer size={22} />}>
            {() => (
              <label className="pdx-mosaic-hold">
                <Text size="sm" span>
                  Each year
                </Text>
                <Text size="sm" span className="pdx-mosaic-time">
                  {yearMs / 1000} s
                </Text>
                <input
                  type="range"
                  aria-label="Seconds for each year"
                  min={YEAR_MIN_MS / 1000}
                  max={YEAR_MAX_MS / 1000}
                  step={1}
                  value={yearMs / 1000}
                  onChange={(event) => props.onYearMs(Number(event.currentTarget.value) * 1000)}
                />
              </label>
            )}
          </Panel>
        )}
        {props.actions}
      </div>
    </div>
  );
}
