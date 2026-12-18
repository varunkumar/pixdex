import { Badge, Group, Tooltip, UnstyledButton } from '@mantine/core';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { TbCalendar, TbCloudRain, TbFlower, TbLeaf, TbPalette, TbPaw, TbSnowflake, TbSun, TbTag } from 'react-icons/tb';
import { mergeTags } from '../services/mergeTags';
import type { Swatch } from '../services/palette';
import { colorSlug } from '../../shared/colors';
import type { SerializedPhoto } from '../types/api';
import SpeciesEditor from './species/SpeciesEditor';

const SEASON_ICONS: Record<string, typeof TbSun> = {
  summer: TbSun,
  winter: TbSnowflake,
  spring: TbFlower,
  autumn: TbLeaf,
  fall: TbLeaf,
  monsoon: TbCloudRain,
};

const VISIBLE_TAGS = 4;

const Row = ({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) => (
  <Group gap="sm" align="flex-start" wrap="nowrap" role="group" aria-label={label}>
    <Tooltip label={label}>
      <span style={{ display: 'inline-flex', marginTop: 2, color: 'var(--mantine-color-dimmed)' }}>{icon}</span>
    </Tooltip>
    <Group gap={6}>{children}</Group>
  </Group>
);

const Chips = ({ items }: { items: string[] }) => {
  const [all, setAll] = useState(false);
  const hidden = items.length - VISIBLE_TAGS;
  const shown = all || hidden <= 0 ? items : items.slice(0, VISIBLE_TAGS);
  return (
    <>
      {shown.map((item) => (
        <Badge key={item} variant="light" color="gray" size="md" tt="none" fw={400}>
          {item}
        </Badge>
      ))}
      {hidden > 0 && (
        <UnstyledButton
          onClick={() => setAll((v) => !v)}
          aria-expanded={all}
          style={{ fontSize: 'var(--mantine-font-size-xs)', color: 'var(--mantine-color-dimmed)', padding: '0 6px' }}
        >
          {all ? 'Fewer' : `+${hidden} more`}
        </UnstyledButton>
      )}
    </>
  );
};

/** Season, species, merged tags and real colors: one icon for each row, no headings. */
const PhotoTags = ({ photo, palette }: { photo: SerializedPhoto; palette: Swatch[] }) => {
  const SeasonIcon = photo.season ? (SEASON_ICONS[photo.season.toLowerCase()] ?? TbCalendar) : null;
  const tags = mergeTags(photo.subjects, photo.tags);
  const species = photo.species ?? [];
  const edited = photo.overrides?.species != null;

  return (
    <>
      {SeasonIcon && photo.season && (
        <Group gap="xs">
          <Badge
            variant="light"
            color="gray"
            size="lg"
            tt="capitalize"
            leftSection={<SeasonIcon size={16} aria-hidden />}
          >
            {photo.season}
          </Badge>
        </Group>
      )}
      {(species.length > 0 || edited) && (
        <Row icon={<TbPaw size={20} aria-hidden />} label="Species">
          {species.map((sp) => {
            // An owner's species has no model score: show no percentage for it.
            const detail = edited ? sp.scientific : `${sp.scientific} · ${Math.round(sp.score * 100)}%`;
            return (
              <Tooltip key={sp.scientific} label={detail}>
                <Badge
                  variant="light"
                  color="teal"
                  size="md"
                  tt="none"
                  fw={500}
                  tabIndex={0}
                  aria-label={`${sp.common} · ${detail}`}
                >
                  {sp.common}
                </Badge>
              </Tooltip>
            );
          })}
          {species.length === 0 && (
            <Badge variant="light" color="gray" size="md" tt="none" fw={400}>
              Not an animal
            </Badge>
          )}
          <SpeciesEditor photo={photo} />
        </Row>
      )}
      {tags.length > 0 && (
        <Row icon={<TbTag size={20} aria-hidden />} label="Tags">
          <Chips items={tags} />
        </Row>
      )}
      {palette.length > 0 && (
        <Row icon={<TbPalette size={20} aria-hidden />} label="Colors">
          {palette.map((s) => (
            <Tooltip key={s.name} label={`Search ${s.name} photos`}>
              {/* A link, so a click searches this color and Back returns here. */}
              <Link
                to={`/search?colors=${colorSlug(s.name)}`}
                aria-label={`Search ${s.name} photos (${s.share}%, ${s.hex})`}
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: '50%',
                  background: s.hex,
                  border: '1px solid var(--mantine-color-default-border)',
                  display: 'inline-block',
                }}
              />
            </Tooltip>
          ))}
        </Row>
      )}
    </>
  );
};

export default PhotoTags;
