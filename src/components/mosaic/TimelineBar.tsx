import { Text } from '@mantine/core';
import { useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { MdPause, MdPlayArrow } from 'react-icons/md';
import { clock } from '../../mosaic/timeline';
import type { Player } from '../../mosaic/player';
import { Control } from './MosaicControls';

export default function TimelineBar(props: {
  player: Player;
  blocks: { start: number; ms: number; card: boolean }[];
  onPlay?: () => void;
  actions: ReactNode;
  timeline?: ReactNode;
}) {
  const { player, blocks } = props;
  const state = useSyncExternalStore(player.subscribe, player.get);
  const total = blocks.reduce((sum, b) => sum + b.ms, 0);
  const t = Math.min(state.t, total);
  const scrub = (on: boolean) => () => player.setScrubbing(on, Date.now());
  return (
    <div className="pdx-mosaic-bar pdx-slideshow-bar pdx-journey-bar">
      {props.timeline ?? (
        <div
          className="pdx-mosaic-timeline"
          style={{ '--played': `${total ? (t / total) * 100 : 0}%` } as CSSProperties}
        >
          <div className="pdx-mosaic-blocks" aria-hidden>
            {blocks.map((b) => (
              <span key={b.start} data-card={b.card || undefined} style={{ flexGrow: b.ms }} />
            ))}
          </div>
          <input
            type="range"
            aria-label="Timeline"
            aria-valuetext={`${clock(t)} of ${clock(total)}`}
            min={0}
            max={total}
            step={1}
            value={Math.round(t)}
            onChange={(event) => player.seek(Number(event.currentTarget.value), Date.now())}
            onPointerDown={(event) => {
              // The end of the drag comes here, also outside the timeline.
              event.currentTarget.setPointerCapture?.(event.pointerId);
              player.setScrubbing(true, Date.now());
            }}
            onPointerUp={scrub(false)}
            onPointerCancel={scrub(false)}
            onLostPointerCapture={scrub(false)}
          />
        </div>
      )}
      <Control
        label={state.paused ? 'Play' : 'Pause'}
        onClick={() => {
          if (state.paused) props.onPlay?.();
          player.toggle(Date.now());
        }}
      >
        {state.paused ? <MdPlayArrow size={26} /> : <MdPause size={26} />}
      </Control>
      <Text size="xs" c="gray.3" className="pdx-mosaic-time">
        {clock(t)} / {clock(total)}
      </Text>
      <div className="pdx-mosaic-actions">{props.actions}</div>
    </div>
  );
}
