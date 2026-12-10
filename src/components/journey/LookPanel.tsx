import { Alert, ColorSwatch, Group, SegmentedControl, Stack, Text } from '@mantine/core';
import { REEL_MAX } from '../../journey/timeline';
import type { JourneyLook, Pace } from '../../journey/types';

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
  ['plane', 'Plane'],
  ['walk', 'Walker'],
] as const;

interface Props {
  look: JourneyLook;
  pace: Pace;
  /** The video length in seconds. */
  total: number;
  onLook: (look: JourneyLook) => void;
  onPace: (pace: Pace) => void;
}

/** Theme, vehicle, colours and pace, with the video length and the Reel warning. */
export function LookPanel({ look, pace, total, onLook, onPace }: Props) {
  return (
    <Stack gap="xs">
      <Group gap="md">
        <SegmentedControl
          size="xs"
          aria-label="Theme"
          value={look.theme}
          onChange={(v) => onLook({ ...look, theme: v as JourneyLook['theme'] })}
          data={[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
        />
        <SegmentedControl
          size="xs"
          aria-label="Car"
          value={look.car}
          onChange={(v) => onLook({ ...look, car: v as JourneyLook['car'] })}
          data={[
            { value: 'sedan', label: 'Sedan' },
            { value: 'suv', label: 'SUV' },
          ]}
        />
        <SegmentedControl
          size="xs"
          aria-label="Pace"
          value={String(pace)}
          onChange={(v) => onPace(Number(v) as Pace)}
          data={[
            { value: '0.7', label: 'Fast' },
            { value: '1', label: 'Normal' },
            { value: '1.4', label: 'Slow' },
          ]}
        />
      </Group>
      {KINDS.map(([kind, label]) => (
        <Group key={kind} gap={6}>
          <Text size="sm" w={56}>
            {label}
          </Text>
          {COLOURS.map(([name, hex]) => (
            <ColorSwatch
              key={hex}
              component="button"
              type="button"
              color={hex}
              size={22}
              withShadow={false}
              aria-label={`${label} colour ${name}`}
              aria-pressed={look.colors[kind] === hex}
              onClick={() => onLook({ ...look, colors: { ...look.colors, [kind]: hex } })}
              style={{ border: '1px solid var(--mantine-color-gray-5)', outline: look.colors[kind] === hex ? '2px solid var(--mantine-color-blue-5)' : undefined, outlineOffset: 2 }}
            />
          ))}
        </Group>
      ))}
      <Text size="sm">Video length: {Math.round(total)} s</Text>
      {total > REEL_MAX && (
        <Alert color="yellow" p="xs">
          Longer than {REEL_MAX} s: the video does not fit a Reel. Remove stops or pick a faster pace.
        </Alert>
      )}
    </Stack>
  );
}
