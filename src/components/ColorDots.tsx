import { Group, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { COLOR_NAMES, colorSlug } from '../../shared/colors';
import { COLOR_DOT, MAX_PALETTE_COLORS } from '../services/colorParam';

/**
 * The 13 color names as dots: a click adds or removes a color filter (one URL update for each click). With 3
 * picked, only the picked dots stay, because no more can be added.
 */
const ColorDots = ({ value, onChange }: { value: string[]; onChange: (next: string[]) => void }) => {
  const full = value.length >= MAX_PALETTE_COLORS;
  return (
    <Group gap={6} role="group" aria-label="Colors" wrap="wrap">
      <Text size="sm" fw={500} mr={4}>
        Colors
      </Text>
      {COLOR_NAMES.map((name) => {
        const slug = colorSlug(name);
        const on = value.includes(slug);
        if (full && !on) return null;
        return (
          <Tooltip key={slug} label={on ? `Remove ${name}` : name}>
            <UnstyledButton
              aria-label={name}
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((c) => c !== slug) : [...value, slug])}
              style={{
                width: 24,
                height: 24,
                borderRadius: '50%',
                background: COLOR_DOT[name],
                border: '1px solid var(--mantine-color-default-border)',
                outline: on ? '2px solid var(--mantine-color-blue-filled)' : undefined,
                outlineOffset: 2,
              }}
            />
          </Tooltip>
        );
      })}
    </Group>
  );
};

export default ColorDots;
