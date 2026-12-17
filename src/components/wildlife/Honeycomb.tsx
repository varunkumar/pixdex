import { MdMovie, MdArrowBack, MdQuiz } from 'react-icons/md';
import { Control } from '../mosaic/MosaicControls';
import { useShowExport } from '../mosaic/useShowExport';
import LeaveDialog from '../mosaic/LeaveDialog';
import VideoProgress from '../mosaic/VideoProgress';
import { formats, videoFrames, VIDEO_MS } from './video';
import { Button, Group, Loader, Modal, Stack, Title, Text, Paper, Badge, Slider, Center } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { workerApiClient as api } from '../../services/api/WorkerApiClient';
import { getOriginalUrl } from '../../services/originals';
import { board } from './board';
import type { rounds } from './library';
import { createPlayer, type Player } from '../../mosaic/player';
import { INTRO_MS } from '../../mosaic/timeline';
import { createSoundtrack, type Soundtrack } from '../../mosaic/music/soundtrack';
import { TRACKS, type TrackId } from '../../mosaic/music/tracks';
import { slideSpans } from '../../slideshow/timeline';
import TimelineBar from '../mosaic/TimelineBar';
import { MusicPanel } from '../mosaic/ShowControls';
import { blocks, moment, REVEAL, sizes, STEP, TOTAL } from './timeline';

type Game = ReturnType<typeof rounds>;

function Stage({ image, player, level }: { image: HTMLImageElement; player: Player; level: number }) {
  const stage = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [fallback, setFallback] = useState(false);
  useEffect(() => {
    const el = stage.current!;
    try {
      const scene = board(el, image, reduced);
      const sync = () => scene.show(player.get().t);
      sync();
      const off = player.subscribe(sync);
      return () => {
        off();
        scene.dispose();
      };
    } catch {
      queueMicrotask(() => setFallback(true));
    }
  }, [image, reduced, player]);
  return (
    <div className="honey-stage" ref={stage}>
      {fallback ? (
        <img alt="" src={image.src} style={{ filter: 'blur(' + (sizes.length - level) * 4 + 'px)' }} />
      ) : (
        level < sizes.length && <span>↔ Drag to rotate</span>
      )}
    </div>
  );
}

function LevelSeek({ level, seek }: { level: number; seek: (n: number) => void }) {
  const start = useRef<number | null>(null);
  return (
    <div
      className="pdx-mosaic-timeline"
      onPointerDownCapture={() => {
        start.current = level;
      }}
      onPointerCancelCapture={() => {
        start.current = null;
      }}
    >
      <Slider
        w="100%"
        min={0}
        max={sizes.length}
        step={1}
        value={level}
        marks={sizes.map((_, i) => ({ value: i + 1 }))}
        label={null}
        thumbLabel="Reveal level"
        thumbValueText={level === sizes.length ? 'Answer' : 'Clue ' + (level + 1)}
        onChangeEnd={() => {
          start.current = null;
        }}
        onChange={(target) => {
          const from = start.current ?? level;
          const value = from + Math.sign(target - from);
          if (value !== level) seek(value);
        }}
      />
    </div>
  );
}

function Round({
  game,
  index,
  next,
  close,
  track,
  setTrack,
}: {
  game: Game;
  index: number;
  next: () => void;
  close: () => void;
  track: TrackId | null;
  setTrack: (id: TrackId | null) => void;
}) {
  const { photo, choices } = game[index];
  const [image, setImage] = useState<HTMLImageElement>();
  const [error, setError] = useState(false);
  const [answer, setAnswer] = useState('');
  const [guess, setGuess] = useState(false);
  const [player] = useState(() =>
    createPlayer({ faces: 1, t: 1400, paused: true, reduced: false, holds: [TOTAL - INTRO_MS] })
  );
  const level = useSyncExternalStore(player.subscribe, () => moment(player.get().t).level);
  const done = level === sizes.length;
  const [revealed, setRevealed] = useState(false);
  if (done && !revealed) setRevealed(true);
  const sound = useRef<Soundtrack | null>(null);
  useEffect(() => {
    const music = createSoundtrack(player, { spans: () => slideSpans(TOTAL) });
    sound.current = music;
    player.start(Date.now());
    let request = 0;
    const tick = () => {
      player.tick(Date.now());
      schedule();
    };
    function schedule() {
      cancelAnimationFrame(request);
      if (player.running(Date.now())) request = requestAnimationFrame(tick);
    }
    const off = player.subscribe(schedule);
    return () => {
      off();
      cancelAnimationFrame(request);
      music.destroy();
    };
  }, [player]);
  function pause() {
    if (!player.get().paused) player.toggle(Date.now());
  }
  useEffect(() => {
    let active = true;
    const pic = new Image();
    const thumb = api.thumbnailUrl(photo);
    const original = getOriginalUrl(photo);
    const timeout = window.setTimeout(() => {
      if (!pic.complete) pic.src = thumb;
    }, 30000);
    pic.onload = () => {
      clearTimeout(timeout);
      if (active) setImage(pic);
    };
    pic.onerror = () => {
      if (!active) return;
      if (pic.getAttribute('src') === thumb) setError(true);
      else pic.src = thumb;
    };
    pic.src = original ?? thumb;
    return () => {
      active = false;
      clearTimeout(timeout);
      pic.onload = pic.onerror = null;
    };
  }, [photo]);
  const upcoming = game[index + 1]?.photo;
  useEffect(() => {
    if (!image || !upcoming) return;
    const preload = new Image();
    preload.src = getOriginalUrl(upcoming) ?? api.thumbnailUrl(upcoming);
    return () => preload.removeAttribute('src');
  }, [image, upcoming]);
  const output = useShowExport({
    choices: formats(image ?? { width: 1, height: 1 }),
    frames: (size) => (image ? videoFrames(size, image, photo) : null),
    changes: track,
    time: () => player.get().t,
    video: () => ({ faces: 1, holds: [VIDEO_MS - INTRO_MS] }),
    sound: track === null ? undefined : (composer) => composer.spans(track, slideSpans(VIDEO_MS), VIDEO_MS),
    prefix: 'pixdex-honeycomb',
  });
  const leave = () => output.guard.confirm(close);
  const nextLabel = upcoming ? 'Next photo →' : 'Back to Explore';
  return (
    <Stack className="honey">
      <Group justify="space-between">
        <Title>Honeycomb</Title>
        <Button variant="light" leftSection={<MdArrowBack />} onClick={leave}>
          Explore
        </Button>
      </Group>
      <Paper withBorder p="md">
        {error ? (
          <Group>
            Could not load this photo. <Button onClick={() => output.guard.confirm(next)}>{nextLabel}</Button>
          </Group>
        ) : !image ? (
          <Center h={320}>
            <Loader />
          </Center>
        ) : (
          <>
            <Group justify="space-between" gap="sm">
              <Stack gap={4}>
                <Text size="sm" c="dimmed">
                  Photo {index + 1} of {game.length}
                </Text>
                <Title order={2}>{done ? photo.common : 'Which animal is it?'}</Title>
                {done && (
                  <Text size="sm" c="dimmed">
                    {photo.scientific} · {photo.album}
                  </Text>
                )}
              </Stack>
              <Group gap="xs" aria-live="polite">
                <Badge size="lg" variant="light">
                  {done ? answer || 'Answer' : 'Clue ' + (level + 1) + ' of ' + sizes.length}
                </Badge>
                {!revealed && choices.length === 1 && (
                  <Text size="sm" fw={500}>
                    Guess aloud
                  </Text>
                )}
              </Group>
            </Group>
            <Stage image={image} player={player} level={level} />
            {!output.making && (
              <TimelineBar
                timeline={
                  <LevelSeek
                    level={level}
                    seek={(n) => {
                      pause();
                      player.seek(n * STEP + 1400, Date.now());
                    }}
                  />
                }
                player={player}
                blocks={blocks}
                onPlay={() => sound.current?.setTrack(track)}
                actions={
                  <>
                    {!revealed && choices.length > 1 && (
                      <Button
                        size="sm"
                        leftSection={<MdQuiz />}
                        onClick={() => {
                          pause();
                          setGuess(true);
                        }}
                      >
                        Guess now
                      </Button>
                    )}
                    {done && (
                      <Button size="sm" onClick={() => output.guard.confirm(next)}>
                        {nextLabel}
                      </Button>
                    )}
                    <MusicPanel
                      track={track}
                      onChange={(id) => {
                        output.guard.confirm(() => {
                          setTrack(id);
                          sound.current?.setTrack(id);
                        });
                      }}
                    />
                    {output.choice && (
                      <Control
                        label="Download video"
                        onClick={() => {
                          pause();
                          output.downloadVideo(output.choice!);
                        }}
                      >
                        <MdMovie size={22} />
                      </Control>
                    )}
                  </>
                }
              />
            )}
            {output.video && (
              <VideoProgress
                job={output.video}
                onCancel={output.cancelVideo}
                onClose={output.closeVideo}
                onDownload={output.download}
                onShare={output.share}
              />
            )}
            {output.failed && <div role="alert">{output.failed}</div>}
            <LeaveDialog guard={output.guard} />
          </>
        )}
      </Paper>
      <Modal opened={guess} onClose={() => setGuess(false)} title="Which animal is it?" centered>
        {choices.map((c) => (
          <Button
            key={c}
            fullWidth
            variant="light"
            mb="xs"
            onClick={() => {
              setGuess(false);
              setAnswer(c === photo.common ? 'Correct' : 'Your guess · ' + c);
              player.seek(REVEAL + 1400, Date.now());
            }}
          >
            {c}
          </Button>
        ))}
      </Modal>
    </Stack>
  );
}
export default function Honeycomb({ game, close }: { game: Game; close: () => void }) {
  const [index, setIndex] = useState(0);
  const [track, setTrack] = useState<TrackId | null>(TRACKS[0].id);
  return (
    <Round
      key={index}
      game={game}
      index={index}
      track={track}
      setTrack={setTrack}
      close={close}
      next={() => (index + 1 < game.length ? setIndex(index + 1) : close())}
    />
  );
}
