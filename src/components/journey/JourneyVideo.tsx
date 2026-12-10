import { Button, Stack, Text } from '@mantine/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MdMovie } from 'react-icons/md';
import { createJourneyFrames, TilesFailed } from '../../journey/frames';
import { journeyImages } from '../../journey/images';
import { overlayText } from '../../journey/overlay';
import { pickStyle } from '../../journey/services';
import { createSoundCache } from '../../journey/music';
import { plainStyle } from '../../journey/style';
import { buildTimeline, musicSpans } from '../../journey/timeline';
import type { JourneyData } from '../../journey/types';
import type { TrackId } from '../../mosaic/music/tracks';
import { TALL_CHOICES } from '../../mosaic/support';
import { CARD_MS, withCards } from '../../mosaic/cards';
import { INTRO_MS } from '../../mosaic/timeline';
import LeaveDialog from '../mosaic/LeaveDialog';
import { useShowExport } from '../mosaic/useShowExport';
import VideoProgress from '../mosaic/VideoProgress';

interface Props {
  data: JourneyData;
  title: string;
  /** The line under the title on the opening card, for example the dates. */
  sub: string;
  /** The days of the journey, for the closing card. */
  days: number | null;
  /** The map credit of the provider that answered, or null for the plain map. */
  credit: string | null;
  /** The music of the stage, or null for none. */
  track: TrackId | null;
  /** Photo id to thumbnail URL, as the stage has them. */
  photos: Record<string, string>;
  /** Called before a video starts: the editor saves the journey. */
  onStart: () => void;
}

/** Waits this long after the last change before the music is composed ahead. */
const COMPOSE_AFTER_MS = 1500;

/** The 9:16 video of a journey: download and progress. If the map tiles do not load, it makes the video again on the plain map. */
export function JourneyVideo({ data, title, sub, days, credit, track, photos, onStart }: Props) {
  /** Set when the tiles of a video did not load: later videos of this visit use the plain map. */
  const plain = useRef(false);
  const [plainNote, setPlainNote] = useState(false);
  /** Set when a video failed on the tiles: it is made again when it has ended. */
  const retry = useRef(false);
  const timeline = useMemo(() => buildTimeline(data), [data]);
  const totalMs = Math.round(timeline.total * 1000);
  /** The video: the PixdeX card, the journey, and the PixdeX card again, as in the other videos. */
  const videoMs = totalMs + 2 * CARD_MS;
  const images = useMemo(() => journeyImages(data.look, photos), [data.look, photos]);
  const changes = useMemo(() => ({ data, title, track }), [data, title, track]);
  const spans = useMemo(() => musicSpans(timeline, CARD_MS), [timeline]);

  // The music is composed in the background, so the download does not wait for it.
  const [sounds] = useState(() => createSoundCache());
  useEffect(() => {
    if (track === null) return;
    const timer = window.setTimeout(() => sounds.prepare(track, spans, videoMs), COMPOSE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [sounds, track, spans, videoMs]);
  useEffect(() => () => sounds.dispose(), [sounds]);

  const exports = useShowExport({
    frames: (size, forVideo) => {
      if (!forVideo) return null;
      const theme = data.look.theme;
      const style = plain.current ? plainStyle(theme) : pickStyle(theme).then((r) => r.style);
      // The plain map has no map data, so it has no credit.
      const text = overlayText(data, title, sub, { days, credit: plain.current ? null : credit });
      const source = createJourneyFrames(data, size, { text, images, style });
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
      return withCards(source, { showMs: totalMs, introMs: CARD_MS, endMs: CARD_MS, subtitle: title || undefined });
    },
    choices: TALL_CHOICES,
    time: () => 0,
    // The video is INTRO_MS plus the one hold.
    video: () => ({ faces: 1, holds: [Math.max(0, videoMs - INTRO_MS)] }),
    sound: track === null ? undefined : (composer) => sounds.get(track, spans, videoMs, composer),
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
      {!making && (
        <Button
          size="xs"
          variant="light"
          leftSection={<MdMovie size={16} />}
          onClick={() => {
            onStart();
            downloadVideo(choice);
          }}
        >
          Download video
        </Button>
      )}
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
