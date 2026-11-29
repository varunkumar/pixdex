import { Stack, Text, UnstyledButton } from '@mantine/core';
import { useSyncExternalStore, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { MdPause, MdPlayArrow, MdSkipNext, MdSkipPrevious, MdStyle, MdTimer } from 'react-icons/md';
import type { Player } from '../../mosaic/player';
import { clock, duration, INTRO_MS } from '../../mosaic/timeline';
import { LOOKS, type Look } from '../../slideshow/layout/types';
import { SCENE_MS, sceneAt, type Minutes } from '../../slideshow/timeline';
import { Control } from '../mosaic/MosaicControls';
import { Panel } from '../mosaic/ShowControls';

/** One row of a small panel. */
function Choice(props: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <UnstyledButton className="pdx-mosaic-row" aria-pressed={props.pressed} onClick={props.onClick}>
      <Text size="sm">{props.children}</Text>
    </UnstyledButton>
  );
}

/** The picked look. */
export function LookPanel(props: { look: Look; onChange: (look: Look) => void }): ReactElement {
  const name = LOOKS.find((l) => l.id === props.look)!.name;
  return (
    <Panel label={`Look: ${name}`} icon={<MdStyle size={22} />}>
      {(close) => (
        <Stack gap={4}>
          {LOOKS.map((look) => (
            <Choice
              key={look.id}
              pressed={look.id === props.look}
              onClick={() => {
                props.onChange(look.id);
                close();
              }}
            >
              {look.name}
            </Choice>
          ))}
        </Stack>
      )}
    </Panel>
  );
}

/** The length of the show. It shows only when the album has a choice. */
export function LengthPanel(props: { minutes: Minutes; choices: Minutes[]; onChange: (minutes: Minutes) => void }) {
  if (props.choices.length < 2) return null;
  return (
    <Panel label={`Length: ${props.minutes} min`} icon={<MdTimer size={22} />}>
      {(close) => (
        <Stack gap={4}>
          {props.choices.map((minutes) => (
            <Choice
              key={minutes}
              pressed={minutes === props.minutes}
              onClick={() => {
                props.onChange(minutes);
                close();
              }}
            >
              {minutes} {minutes === 1 ? 'minute' : 'minutes'}
            </Choice>
          ))}
        </Stack>
      )}
    </Panel>
  );
}

/** The player of the slideshow: play, a timeline of the scenes, time and the given actions. */
export default function SlideshowBar(props: {
  player: Player;
  scenes: number;
  /** With reduced motion: the still moment that shows, and the step to the next one. */
  still: { at: number; of: number; step: (by: 1 | -1) => void } | null;
  actions?: ReactNode;
}): ReactElement | null {
  const { player, scenes, still } = props;
  const state = useSyncExternalStore(player.subscribe, player.get);
  // A still show needs no start of the player.
  if (!still && !state.started) return null;
  const total = duration(1, state.holds);
  const scene = sceneAt(state.t, scenes).index;
  const named = state.t < INTRO_MS ? 'Start' : `Scene ${scene + 1} of ${scenes}`;
  const scrub = (on: boolean) => () => player.setScrubbing(on, Date.now());
  /** One block for the intro and one for each scene. */
  const blocks = [0, ...Array.from({ length: scenes }, (_, i) => INTRO_MS + i * SCENE_MS)];

  return (
    <div className="pdx-mosaic-bar pdx-slideshow-bar">
      {still ? (
        <>
          <Control label="Previous" onClick={() => still.step(-1)}>
            <MdSkipPrevious size={26} />
          </Control>
          <Text size="xs" c="gray.3" className="pdx-mosaic-time" role="status">
            {still.at + 1} of {still.of}
          </Text>
          <Control label="Next" onClick={() => still.step(1)}>
            <MdSkipNext size={26} />
          </Control>
        </>
      ) : (
        <>
          <Control label={state.paused ? 'Play' : 'Pause'} onClick={() => player.toggle(Date.now())}>
            {state.paused ? <MdPlayArrow size={26} /> : <MdPause size={26} />}
          </Control>
          <div className="pdx-mosaic-timeline" style={{ '--played': `${(state.t / total) * 100}%` } as CSSProperties}>
            <div className="pdx-mosaic-blocks" aria-hidden>
              {blocks.map((start, i) => (
                <span key={start} style={{ flexGrow: (blocks[i + 1] ?? total) - start }} />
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
              // The left and right keys go to the previous and next scene, as on the whole page.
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
      <div className="pdx-mosaic-actions">{props.actions}</div>
    </div>
  );
}
