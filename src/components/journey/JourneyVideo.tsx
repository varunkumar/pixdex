import { Button, Group, Select, Stack, Text } from '@mantine/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MdMovie } from 'react-icons/md';
import { createJourneyFrames, TilesFailed } from '../../journey/frames';
import { journeyImages } from '../../journey/images';
import { overlayText } from '../../journey/overlay';
import { pickStyle } from '../../journey/services';
import { ATTRIBUTION, plainStyle } from '../../journey/style';
import { buildTimeline, musicSpans } from '../../journey/timeline';
import type { JourneyData } from '../../journey/types';
import { CARD_MS, withCards } from '../../mosaic/cards';
import { isTrack, TRACKS, type TrackId } from '../../mosaic/music/tracks';
import { TALL_CHOICES } from '../../mosaic/support';
import { INTRO_MS } from '../../mosaic/timeline';
import LeaveDialog from '../mosaic/LeaveDialog';
import { useShowExport } from '../mosaic/useShowExport';
import VideoProgress from '../mosaic/VideoProgress';

interface Props {
  data: JourneyData;
  title: string;
  /** Photo id to thumbnail URL, as the stage has them. */
  photos: Record<string, string>;
  /** Called before a video starts: the editor saves the journey. */
  onStart: () => void;
}

const MUSIC = [{ value: 'off', label: 'Off' }, ...TRACKS.map((t) => ({ value: t.id, label: t.name }))];

/** The 9:16 video of a journey: music, download, progress. If the map tiles do not load, it makes the video again on the plain map. */
export function JourneyVideo({ data, title, photos, onStart }: Props) {
  const [track, setTrack] = useState<TrackId | null>(TRACKS[0].id);
  /** Set when the tiles of a video did not load: later videos of this visit use the plain map. */
  const plain = useRef(false);
  const [plainNote, setPlainNote] = useState(false);
  /** Set when a video failed on the tiles: it is made again when it has ended. */
  const retry = useRef(false);
  const timeline = useMemo(() => buildTimeline(data), [data]);
  const totalMs = Math.round(timeline.total * 1000);
  const images = useMemo(() => journeyImages(data.look, photos), [data.look, photos]);
  const changes = useMemo(() => ({ data, title, track }), [data, title, track]);

  const exports = useShowExport({
    frames: (size, forVideo) => {
      if (!forVideo) return null;
      const theme = data.look.theme;
      const style = plain.current ? plainStyle(theme) : pickStyle(theme).then((r) => r.style);
      const source = createJourneyFrames(data, size, { text: overlayText(data, title, ''), images, style });
      const prepare = source.prepare!.bind(source);
      // useShowExport shows one message for each failure, so the tile failure comes back through this flag.
      source.prepare = async (t) => {
        try {
          await prepare(t);
        } catch (error) {
          if (error instanceof TilesFailed && !plain.current) {
            plain.current = true;
            retry.current = true;
            setPlainNote(true);
          }
          throw error;
        }
      };
      return withCards(source, { showMs: totalMs, introMs: CARD_MS, endMs: CARD_MS, subtitle: title || undefined, endSubtitle: ATTRIBUTION });
    },
    choices: TALL_CHOICES,
    time: () => 0,
    // The video is the cards and the journey: INTRO_MS plus the one hold.
    video: () => ({ faces: 1, holds: [totalMs + 2 * CARD_MS - INTRO_MS] }),
    sound: track === null ? undefined : (composer) => composer.spans(track, musicSpans(timeline, CARD_MS), totalMs + 2 * CARD_MS),
    prefix: 'pixdex-journey',
    changes,
  });
  const { video, making, choice, downloadVideo } = exports;

  // The failed video has ended: make it again on the plain map.
  useEffect(() => {
    if (!retry.current || making || !choice) return;
    retry.current = false;
    downloadVideo(choice);
  }, [making, choice, downloadVideo]);

  if (!choice) return null;
  return (
    <Stack gap={6}>
      <Group gap="xs" wrap="nowrap">
        <Select
          size="xs"
          label="Music"
          data={MUSIC}
          value={track ?? 'off'}
          onChange={(v) => setTrack(isTrack(v) ? v : null)}
          allowDeselect={false}
          w={140}
        />
        {!making && (
          <Button
            mt="lg"
            size="xs"
            leftSection={<MdMovie size={16} />}
            onClick={() => {
              onStart();
              downloadVideo(choice);
            }}
          >
            Download video
          </Button>
        )}
      </Group>
      {video && (
        <VideoProgress job={video} onCancel={exports.cancelVideo} onClose={exports.closeVideo} onDownload={exports.download} onShare={exports.share} />
      )}
      {plainNote && (
        <Text size="xs" c="dimmed">
          The map tiles did not load, so the video uses the plain map.
        </Text>
      )}
      {exports.failed && (
        <Text role="alert" size="xs" c="red">
          {exports.failed}
        </Text>
      )}
      <LeaveDialog guard={exports.guard} />
    </Stack>
  );
}
