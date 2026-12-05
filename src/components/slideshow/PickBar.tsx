import { Button, Group, Paper, Text } from '@mantine/core';
import { MdClose, MdPlayArrow } from 'react-icons/md';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { MAX_PICKS, type PickedForShow } from '../../slideshow/picks';
import { MIN_SLIDESHOW_PHOTOS } from '../../slideshow/timeline';

/** The picks of the pick mode, at the bottom of the album page. */
export default function PickBar(props: {
  picks: PickedForShow[];
  onChange: (picks: PickedForShow[]) => void;
  onDone: () => void;
  onPlay: () => void;
}) {
  const { picks } = props;
  const missing = MIN_SLIDESHOW_PHOTOS - picks.length;
  return (
    <Paper className="pdx-pick-bar" withBorder shadow="md" p="xs" role="region" aria-label="Slideshow photos">
      {picks.length > 0 && (
        <div className="pdx-pick-list">
          {picks.map((pick, i) => (
            <button
              key={pick.id}
              type="button"
              className="pdx-pick-thumb"
              aria-label={`Remove photo ${i + 1}`}
              onClick={() => props.onChange(picks.filter((p) => p.id !== pick.id))}
            >
              <img src={workerApiClient.thumbnailUrl({ thumbnailUrl: `/thumbnails/${pick.hash}` })} alt="" />
              <MdClose size={14} aria-hidden />
            </button>
          ))}
        </div>
      )}
      <Group justify="space-between" gap="xs">
        <Group gap="sm">
          <Text fw={600} size="sm" role="status">
            {picks.length} of {MAX_PICKS}
          </Text>
          <Text size="sm" c="dimmed">
            {missing > 0
              ? `Pick ${missing} more ${missing === 1 ? 'photo' : 'photos'} to play.`
              : picks.length === MAX_PICKS
                ? `${MAX_PICKS} photos is the limit`
                : ''}
          </Text>
        </Group>
        <Group gap="xs">
          {picks.length > 0 && (
            <Button size="xs" variant="subtle" onClick={() => props.onChange([])}>
              Clear
            </Button>
          )}
          <Button size="xs" variant="default" onClick={props.onDone}>
            Done
          </Button>
          {missing <= 0 && (
            <Button size="xs" leftSection={<MdPlayArrow size={16} />} onClick={props.onPlay}>
              Play
            </Button>
          )}
        </Group>
      </Group>
    </Paper>
  );
}
