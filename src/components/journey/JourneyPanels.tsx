import { ColorSwatch, Group, Stack, Text, UnstyledButton } from '@mantine/core';
import type { ReactNode } from 'react';
import { MdCheck, MdPalette, MdTimer } from 'react-icons/md';
import { trainColor } from '../../journey/stops';
import { REEL_MAX } from '../../journey/timeline';
import type { JourneyLook, Pace } from '../../journey/types';
import { Panel } from '../mosaic/ShowControls';

const COLOURS = [
  ['Red', '#d7262e'],
  ['Black', '#1f2228'],
  ['Blue', '#1f5fd6'],
  ['White', '#f4f5f7'],
  ['Yellow', '#f2b705'],
  ['Green', '#1f9d55'],
  ['Orange', '#f26b1d'],
] as const;
const KINDS = [
  ['car', 'Car'],
  ['train', 'Train'],
  ['plane', 'Plane'],
  ['walk', 'Walker'],
] as const;
const PACES: [Pace, string][] = [
  [1.4, 'Slow'],
  [1, 'Normal'],
  [0.7, 'Fast'],
];

/** One choice of a small panel. */
function Choice(props: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <UnstyledButton className="pdx-mosaic-row pdx-journey-choice" aria-pressed={props.pressed} onClick={props.onClick}>
      <Text size="sm">{props.children}</Text>
    </UnstyledButton>
  );
}

/** The map theme, the car shape and the colour of each vehicle. */
export function StylePanel({ look, onLook }: { look: JourneyLook; onLook: (look: JourneyLook) => void }) {
  return (
    <Panel label="Map and colours" icon={<MdPalette size={22} />}>
      {() => (
        <Stack gap={8} miw={250}>
          <Group gap={4} wrap="nowrap">
            <Text size="xs" c="gray.4" w={56}>
              Map
            </Text>
            <Choice pressed={look.theme === 'dark'} onClick={() => onLook({ ...look, theme: 'dark' })}>
              Dark
            </Choice>
            <Choice pressed={look.theme === 'light'} onClick={() => onLook({ ...look, theme: 'light' })}>
              Light
            </Choice>
          </Group>
          <Group gap={4} wrap="nowrap">
            <Text size="xs" c="gray.4" w={56}>
              Car
            </Text>
            <Choice pressed={look.car === 'sedan'} onClick={() => onLook({ ...look, car: 'sedan' })}>
              Sedan
            </Choice>
            <Choice pressed={look.car === 'suv'} onClick={() => onLook({ ...look, car: 'suv' })}>
              SUV
            </Choice>
          </Group>
          {KINDS.map(([kind, label]) => {
            const current = kind === 'train' ? trainColor(look) : look.colors[kind];
            return (
            <Group key={kind} gap={6} wrap="nowrap">
              <Text size="xs" c="gray.4" w={56}>
                {label}
              </Text>
              {COLOURS.map(([name, hex]) => (
                <ColorSwatch
                  key={hex}
                  component="button"
                  type="button"
                  color={hex}
                  size={20}
                  withShadow={false}
                  aria-label={`${label} colour ${name}`}
                  aria-pressed={current === hex}
                  onClick={() => onLook({ ...look, colors: { ...look.colors, [kind]: hex } })}
                  className="pdx-journey-swatch"
                >
                  {/* A check marks the picked colour, so it does not look like the focus ring. */}
                  {current === hex && <MdCheck size={14} color={name === 'White' || name === 'Yellow' ? '#000' : '#fff'} aria-hidden />}
                </ColorSwatch>
              ))}
            </Group>
            );
          })}
        </Stack>
      )}
    </Panel>
  );
}

/** The pace of the whole video, and its length against a Reel. */
export function TimePanel({ pace, total, onPace }: { pace: Pace; total: number; onPace: (pace: Pace) => void }) {
  const seconds = Math.round(total);
  return (
    <Panel label="Video time" icon={<MdTimer size={22} />}>
      {() => (
        <Stack gap={8} maw={260}>
          <Group gap={4} wrap="nowrap">
            <Text size="xs" c="gray.4" w={44}>
              Pace
            </Text>
            {PACES.map(([value, label]) => (
              <Choice key={value} pressed={pace === value} onClick={() => onPace(value)}>
                {label}
              </Choice>
            ))}
          </Group>
          <Text size="sm" c={total > REEL_MAX ? 'yellow.5' : undefined}>
            {seconds} s ·{' '}
            {total > REEL_MAX ? `too long for a Reel (${REEL_MAX} s at most). Remove stops or pick Fast.` : `fits a Reel (${REEL_MAX} s at most)`}
          </Text>
          <Text size="xs" c="gray.4">
            Set the time of one stop or one trip in the stop itself.
          </Text>
        </Stack>
      )}
    </Panel>
  );
}
