import { Group, SegmentedControl, Stack, Switch, Text, TextInput, UnstyledButton } from '@mantine/core';
import { useId, useState } from 'react';
import { MdExpandMore } from 'react-icons/md';
import { CLOSING_TEXT } from '../../journey/overlay';
import type { CardSeconds, JourneyCard } from '../../journey/types';

/** A photo that the opening card can show: one of the picked photos. */
export interface CardPhoto {
  id: string;
  url: string;
  /** Where the photo is picked, such as "stop 2". */
  label: string;
}

interface Props {
  which: 'open' | 'close';
  card: JourneyCard;
  /** The journey title: the default title of the opening card. */
  title: string;
  /** The date range: the default subtitle of the opening card. */
  sub: string;
  /** The stats line that the card shows, such as "5 stops · 412 km". */
  stats: string;
  photos: CardPhoto[];
  onChange: (patch: Partial<JourneyCard>) => void;
}

const SECONDS: CardSeconds[] = [1.5, 2, 3];

/** The opening or the closing card of the video, as a row before or after the stops. Closed by default. */
export function CardRow({ which, card, title, sub, stats, photos, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const bodyId = useId();
  const opening = which === 'open';
  const name = opening ? 'Opening card' : 'Closing card';
  const text = card.text ?? (opening ? title : CLOSING_TEXT);
  const photo = photos.find((p) => p.id === card.photoId) ?? photos[0];
  const isOpen = open && card.on;
  return (
    <div className="pdx-journey-stop pdx-journey-card" data-open={isOpen || undefined}>
      <div className="pdx-journey-stop-head">
        <span className="pdx-journey-card-icon" aria-hidden="true">
          {opening ? '🎬' : '🏁'}
        </span>
        {card.on ? (
          <UnstyledButton className="pdx-journey-stop-toggle" aria-expanded={isOpen} aria-controls={bodyId} onClick={() => setOpen(!open)}>
            <span className="pdx-journey-stop-text">
              <Text size="sm" fw={600} component="span" display="block">
                {name}
              </Text>
              <Text size="xs" c="dimmed" truncate component="span" display="block">
                {`${text} · ${card.seconds} s`}
              </Text>
            </span>
            <MdExpandMore className="pdx-journey-chevron" aria-hidden="true" />
          </UnstyledButton>
        ) : (
          <span className="pdx-journey-stop-text pdx-journey-card-off">
            <Text size="sm" fw={600} component="span" display="block">
              {name}
            </Text>
            <Text size="xs" c="dimmed" component="span" display="block">
              Off
            </Text>
          </span>
        )}
        <Switch size="sm" aria-label={`Show the ${name.toLowerCase()}`} checked={card.on} onChange={(e) => onChange({ on: e.currentTarget.checked })} />
      </div>
      {isOpen && (
        <Stack id={bodyId} gap="xs" className="pdx-journey-stop-body">
          <TextInput
            size="xs"
            label={opening ? 'Title' : 'Text'}
            placeholder={opening ? title : CLOSING_TEXT}
            maxLength={80}
            value={card.text ?? ''}
            onChange={(e) => onChange({ text: e.currentTarget.value || null })}
          />
          {opening && (
            <TextInput size="xs" label="Subtitle" placeholder={sub} maxLength={80} value={card.sub ?? ''} onChange={(e) => onChange({ sub: e.currentTarget.value || null })} />
          )}
          {opening && (
            <Stack gap={4}>
              <Group gap="xs">
                <Text size="xs" c="dimmed">
                  Photo
                </Text>
                <Text size="xs">{photo ? `The photo of ${photo.label}` : 'No photo picked yet'}</Text>
                {photos.length > 1 && (
                  <UnstyledButton aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
                    <Text size="xs" fw={600}>
                      Change
                    </Text>
                  </UnstyledButton>
                )}
              </Group>
              {choosing && (
                <Group gap={6}>
                  {photos.map((p) => (
                    <UnstyledButton
                      key={p.id}
                      className="pdx-journey-dock-item"
                      aria-label={`Photo of ${p.label}`}
                      aria-pressed={p.id === photo?.id}
                      data-picked={p.id === photo?.id || undefined}
                      onClick={() => {
                        onChange({ photoId: p.id });
                        setChoosing(false);
                      }}
                    >
                      {p.url ? <img src={p.url} alt="" loading="lazy" /> : null}
                    </UnstyledButton>
                  ))}
                </Group>
              )}
            </Stack>
          )}
          <Switch size="xs" label="Stats" description={stats} checked={card.stats} onChange={(e) => onChange({ stats: e.currentTarget.checked })} />
          <Group gap="xs">
            <Text size="xs" c="dimmed">
              Time
            </Text>
            <SegmentedControl
              size="xs"
              aria-label={`Time of the ${name.toLowerCase()}`}
              data={SECONDS.map((s) => ({ value: String(s), label: `${s} s` }))}
              value={String(card.seconds)}
              onChange={(v) => onChange({ seconds: Number(v) as CardSeconds })}
            />
          </Group>
        </Stack>
      )}
    </div>
  );
}
