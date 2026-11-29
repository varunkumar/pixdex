import { ActionIcon, Group, Popover, Stack, Text, UnstyledButton } from '@mantine/core';
import { useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { MdClose, MdPause, MdPlayArrow } from 'react-icons/md';
import type { Player } from '../../mosaic/player';
import { blocks, clock, duration, faceOf, momentAt } from '../../mosaic/timeline';
import type { PersonSummary } from '../../types/api';
import FaceTile from '../FaceTile';
import { Control } from './MosaicControls';

/** A face circle. The text beside it names the person, so screen readers skip the picture. */
const Face = ({ person, size }: { person: PersonSummary; size: number }) => (
  <span aria-hidden>
    <FaceTile face={{ ...person.cover!, personName: null }} size={size} round />
  </span>
);

/** The current person. A click opens the selected people. */
function People(props: {
  people: PersonSummary[];
  current: PersonSummary;
  nameOf: (id: string) => string;
  fixed: string;
  onShow: (index: number) => void;
  onRemove: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const name = props.nameOf(props.current.id);
  // Escape closes the list only: without this, the page dialog closes too.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    setOpen(false);
  };
  return (
    <Popover opened={open} onChange={setOpen} position="top-start" withinPortal={false} trapFocus>
      <Popover.Target>
        <UnstyledButton className="pdx-mosaic-who" aria-label={`People: ${name}`} title="People" onClick={() => setOpen((v) => !v)}>
          <Face person={props.current} size={40} />
          <Text size="sm" truncate>
            {name}
          </Text>
        </UnstyledButton>
      </Popover.Target>
      <Popover.Dropdown className="pdx-mosaic-list" onKeyDown={onKeyDown}>
        <Stack gap={4}>
          {props.people.map((person, index) => (
            <Group key={person.id} gap={4} wrap="nowrap">
              <UnstyledButton
                className="pdx-mosaic-row"
                aria-label={`Show ${props.nameOf(person.id)}`}
                aria-current={person.id === props.current.id || undefined}
                onClick={() => {
                  props.onShow(index);
                  setOpen(false);
                }}
              >
                <Face person={person} size={32} />
                <span>
                  <Text size="sm">{props.nameOf(person.id)}</Text>
                  <Text size="xs" c="gray.5">
                    {person.photoCount} {person.photoCount === 1 ? 'photo' : 'photos'}
                  </Text>
                </span>
              </UnstyledButton>
              {person.id !== props.fixed && (
                <ActionIcon
                  variant="subtle"
                  color="gray.0"
                  aria-label={`Remove ${props.nameOf(person.id)}`}
                  onClick={() => props.onRemove(person.id)}
                >
                  <MdClose size={16} />
                </ActionIcon>
              )}
            </Group>
          ))}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

/** The controls of the show, like a video player: current person, play, timeline, time and the given actions. */
export default function PlayerBar(props: {
  player: Player;
  people: PersonSummary[];
  nameOf: (id: string) => string;
  /** The person of the page, who stays selected. */
  fixed: string;
  onRemove: (id: string) => void;
  actions?: ReactNode;
}): ReactElement | null {
  const { player, people, nameOf } = props;
  const state = useSyncExternalStore(player.subscribe, player.get);
  if (!state.started) return null;

  const current = people[faceOf(momentAt(state.t, state.faces, state.holds))] ?? people[0];
  const total = duration(state.faces, state.holds);
  const scrub = (on: boolean) => () => player.setScrubbing(on, Date.now());

  return (
    <div className="pdx-mosaic-bar">
      <People
        people={people}
        current={current}
        nameOf={nameOf}
        fixed={props.fixed}
        onShow={(index) => player.goTo(index, Date.now())}
        onRemove={props.onRemove}
      />
      {!state.reduced && (
        <Control label={state.paused ? 'Play' : 'Pause'} onClick={() => player.toggle(Date.now())}>
          {state.paused ? <MdPlayArrow size={26} /> : <MdPause size={26} />}
        </Control>
      )}
      <div className="pdx-mosaic-timeline" style={{ '--played': `${(state.t / total) * 100}%` } as CSSProperties}>
        <div className="pdx-mosaic-blocks" aria-hidden>
          {blocks(state.faces, state.holds).map((block) => (
            <span key={block.start} style={{ flexGrow: block.ms }} />
          ))}
        </div>
        <input
          type="range"
          aria-label="Timeline"
          aria-valuetext={`${nameOf(current.id)}, ${clock(state.t)} of ${clock(total)}`}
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
          // The left and right keys go to the previous and next person, as on the whole page.
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.preventDefault();
          }}
        />
      </div>
      <Text size="xs" c="gray.3" className="pdx-mosaic-time">
        {clock(state.t)} / {clock(total)}
      </Text>
      <div className="pdx-mosaic-actions">{props.actions}</div>
    </div>
  );
}
