import { Badge, Group, Text, Tooltip } from '@mantine/core';
import type { ReactNode } from 'react';
import {
  TbCalendar,
  TbCloudRain,
  TbFlower,
  TbLayoutGrid,
  TbLeaf,
  TbPalette,
  TbPaw,
  TbSnowflake,
  TbSun,
  TbTag,
  TbTrees,
  TbUserSquare,
} from 'react-icons/tb';
import type { Swatch } from '../services/palette';
import type { SerializedPhoto } from '../types/api';

const SEASON_ICONS: Record<string, typeof TbSun> = {
  summer: TbSun,
  winter: TbSnowflake,
  spring: TbFlower,
  autumn: TbLeaf,
  fall: TbLeaf,
  monsoon: TbCloudRain,
};

const Row = ({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) => (
  <Group gap="sm" align="flex-start" wrap="nowrap" role="group" aria-label={label}>
    <Tooltip label={label}>
      <span style={{ display: 'inline-flex', marginTop: 4, color: 'var(--mantine-color-dimmed)' }}>{icon}</span>
    </Tooltip>
    <Group gap={6}>{children}</Group>
  </Group>
);

const Chips = ({ items }: { items: string[] }) => (
  <>
    {items.map((item) => (
      <Badge key={item} variant="outline" color="gray" size="md" tt="none" fw={400}>
        {item}
      </Badge>
    ))}
  </>
);

/** Season, environment, species, subjects, tags, real colors and patterns: one icon for each row, no headings. */
const PhotoTags = ({ photo, palette }: { photo: SerializedPhoto; palette: Swatch[] }) => {
  const SeasonIcon = photo.season ? (SEASON_ICONS[photo.season.toLowerCase()] ?? TbCalendar) : null;
  const species = (photo.species ?? []).map((s) => `${s.common} · ${s.scientific} · ${Math.round(s.score * 100)}%`);

  return (
    <>
      {(photo.season || photo.environment) && (
        <Group gap="xs">
          {SeasonIcon && photo.season && (
            <Badge variant="light" color="gray" size="lg" tt="capitalize" leftSection={<SeasonIcon aria-hidden />}>
              {photo.season}
            </Badge>
          )}
          {photo.environment && (
            <Text
              size="sm"
              c="dimmed"
              component="span"
              style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}
            >
              <TbTrees aria-hidden /> {photo.environment}
            </Text>
          )}
        </Group>
      )}
      {species.length > 0 && (
        <Row icon={<TbPaw aria-hidden />} label="Species">
          <Chips items={species} />
        </Row>
      )}
      {photo.subjects.length > 0 && (
        <Row icon={<TbUserSquare aria-hidden />} label="Subjects">
          <Chips items={photo.subjects} />
        </Row>
      )}
      {photo.tags.length > 0 && (
        <Row icon={<TbTag aria-hidden />} label="Tags">
          <Chips items={photo.tags} />
        </Row>
      )}
      {palette.length > 0 && (
        <Row icon={<TbPalette aria-hidden />} label="Colors">
          {palette.map((s) => (
            <Tooltip key={s.hex} label={`${s.name} ${s.hex}`}>
              <span
                role="img"
                aria-label={`${s.name}, ${s.hex}`}
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: '50%',
                  background: s.hex,
                  border: '1px solid var(--mantine-color-default-border)',
                }}
              />
            </Tooltip>
          ))}
        </Row>
      )}
      {photo.patterns.length > 0 && (
        <Row icon={<TbLayoutGrid aria-hidden />} label="Patterns">
          <Chips items={photo.patterns.map(String)} />
        </Row>
      )}
    </>
  );
};

export default PhotoTags;
