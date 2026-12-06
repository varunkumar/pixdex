import { ActionIcon, Button, Group, Progress, Text } from '@mantine/core';
import type { ReactElement } from 'react';
import { MdCheckCircle, MdClose } from 'react-icons/md';

export type VideoStage = 'preparing' | 'music' | 'frames' | 'saving' | 'saved';

export interface VideoJob {
  stage: VideoStage;
  /** The percent of the frames that are drawn. */
  percent: number;
  /** The estimated seconds that are left, or null while it is not known. */
  left: number | null;
  /**
   * The finished video, while its panel is open. `started` tells that the page saved it already, and `kept` that the
   * viewer saved or shared it with a tap.
   */
  file?: { blob: Blob; name: string; started: boolean; kept?: boolean };
}

const TITLES: Record<VideoStage, string> = {
  preparing: 'Preparing the video',
  music: 'Composing the music',
  frames: 'Drawing the frames',
  saving: 'Saving the file',
  saved: 'Video saved. Look in your downloads.',
};
const READY = 'Your video is ready.';

const timeLeft = (seconds: number) =>
  seconds < 60 ? `About ${seconds} s left` : `About ${Math.floor(seconds / 60)} min ${seconds % 60} s left`;

/** What the video does now, how far it is and how long it still takes. */
export default function VideoProgress(props: {
  job: VideoJob;
  onCancel: () => void;
  onClose: () => void;
  /** Saves the file. Absent where a save cannot work (the PixdeX app). */
  onDownload?: () => void;
  /** Opens the share sheet of the device. Absent if it cannot share the file. */
  onShare?: () => void;
}): ReactElement {
  const { stage, percent, left, file } = props.job;
  const saved = stage === 'saved';
  // Only the frames have a known share. The other stages show a moving bar.
  const measured = stage === 'frames';
  return (
    <div className="pdx-mosaic-video">
      <Group gap="xs" wrap="nowrap" justify="space-between">
        <Group gap={6} wrap="nowrap">
          {saved && <MdCheckCircle size={18} aria-hidden />}
          <Text size="sm" role="status">
            {saved && file && !file.started ? READY : TITLES[stage]}
          </Text>
        </Group>
        {saved ? (
          <ActionIcon variant="subtle" color="gray.0" aria-label="Close message" onClick={props.onClose}>
            <MdClose size={16} />
          </ActionIcon>
        ) : (
          <Button size="compact-xs" variant="subtle" color="gray.0" aria-label="Cancel video" onClick={props.onCancel}>
            Cancel
          </Button>
        )}
      </Group>
      {saved && (
        // A tap saves the video: a browser can block a save that starts by itself after long work.
        <Group gap="xs" grow>
          {props.onShare && (
            <Button size="xs" color="gray.0" c="dark.9" onClick={props.onShare}>
              Share or open in
            </Button>
          )}
          {props.onDownload && (
            <Button size="xs" variant={props.onShare ? 'default' : 'filled'} onClick={props.onDownload}>
              Download
            </Button>
          )}
        </Group>
      )}
      {!saved && (
        <>
          <Progress.Root size="sm">
            <Progress.Section
              value={measured ? percent : stage === 'saving' ? 100 : 30}
              color="gray.0"
              striped={!measured}
              animated={!measured}
              aria-label="Video progress"
            />
          </Progress.Root>
          <Group justify="space-between" gap="xs">
            <Text size="xs" c="gray.4" className="pdx-mosaic-time">
              {measured ? `${percent}%` : ''}
            </Text>
            <Text size="xs" c="gray.4">
              {measured && left !== null ? timeLeft(left) : 'Keep this page open.'}
            </Text>
          </Group>
        </>
      )}
    </div>
  );
}
