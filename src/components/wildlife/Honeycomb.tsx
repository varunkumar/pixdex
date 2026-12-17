import { Button, Group, Loader, Modal } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import { useEffect, useRef, useState } from 'react';
import { workerApiClient as api } from '../../services/api/WorkerApiClient';
import { getOriginalUrl } from '../../services/originals';
import { board } from './board';
import type { rounds } from './library';

type Game = ReturnType<typeof rounds>;

function Stage({ image, level }: { image: HTMLImageElement; level: number }) {
  const stage = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof board> | null>(null);
  const reduced = useReducedMotion();
  const [fallback, setFallback] = useState(false);
  useEffect(() => {
    const el = stage.current!;
    try {
      scene.current = board(el, image, reduced);
    } catch {
      // Some devices cannot create a WebGL context.
      el.replaceChildren();
      queueMicrotask(() => setFallback(true));
    }
    return () => {
      scene.current?.dispose();
      scene.current = null;
    };
  }, [image, reduced]);
  useEffect(() => {
    scene.current?.show(level);
  }, [level, image, reduced]);
  return (
    <div className="honey-stage" ref={stage}>
      {fallback ? (
        <img alt="" src={image.src} style={{ filter: 'blur(' + [40, 30, 20, 12, 7, 3, 0][level] + 'px)' }} />
      ) : (
        level < 6 && <span>↔ Drag to rotate</span>
      )}
    </div>
  );
}

function Round({ game, index, next, close }: { game: Game; index: number; next: () => void; close: () => void }) {
  const { photo, choices } = game[index];
  const [image, setImage] = useState<HTMLImageElement>();
  const [error, setError] = useState(false);
  const [level, setLevel] = useState(0);
  const [answer, setAnswer] = useState('');
  const [auto, setAuto] = useState(false);
  const [guess, setGuess] = useState(false);
  const done = level === 6;
  const points = (6 - level) * 100;
  useEffect(() => {
    let active = true;
    const pic = new Image();
    const thumb = api.thumbnailUrl(photo);
    const original = getOriginalUrl(photo);
    pic.onload = () => {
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
  useEffect(() => {
    if (!auto || done) return;
    const id = setTimeout(() => setLevel(level + 1), 2600);
    return () => clearTimeout(id);
  }, [auto, done, level]);
  function replay() {
    setLevel(0);
    setAnswer('');
    setAuto(false);
  }
  const nextLabel = upcoming ? 'Next photo →' : 'Back to Explore';
  return (
    <div className="honey">
      <header>
        <button onClick={close}>‹ Explore</button>
        <small>
          ⬡ Honeycomb · {index + 1} / {game.length}
        </small>
      </header>
      {error ? (
        <div>
          Could not load this photo. <button onClick={next}>{nextLabel}</button>
        </div>
      ) : !image ? (
        <Loader color="yellow" />
      ) : (
        <>
          <section>
            <article>
              <small>{done ? answer || 'Sighting revealed' : 'Clue 0' + (level + 1) + ' / 06'}</small>
              <h1>{done ? photo.common : 'Who’s hiding in the wild?'}</h1>
              <p>
                {done
                  ? photo.scientific + ' · ' + photo.album
                  : 'Watch the cells turn. Guess the animal with as few clues as you can.'}
              </p>
              <div className="honey-track">
                {Array.from({ length: 6 }, (_, i) => (
                  <span key={i} className={i <= level ? 'lit' : ''} />
                ))}
              </div>
              <Group gap="xs">
                {!done && choices.length > 1 && (
                  <button
                    className="gold"
                    onClick={() => {
                      setAuto(false);
                      setGuess(true);
                    }}
                  >
                    Guess now
                  </button>
                )}
                {done ? (
                  <button className="gold" onClick={next}>
                    {nextLabel}
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      setAuto(false);
                      setLevel(level + 1);
                    }}
                  >
                    {level === 5 ? 'Show answer' : 'Reveal more →'}
                  </button>
                )}
              </Group>
            </article>
            <Stage level={level} image={image} />
          </section>
          <footer>
            {!done && <button onClick={() => setAuto(!auto)}>{auto ? 'Ⅱ Pause' : '▷ Auto reveal'}</button>}
            <span aria-live="polite">
              {done ? answer || 'Round complete' : choices.length > 1 ? points + ' points available' : 'Guess aloud'}
            </span>
            <button onClick={replay}>↺ Replay</button>
          </footer>
        </>
      )}
      <Modal opened={guess} onClose={() => setGuess(false)} title="Which animal is it?" centered>
        {choices.map((c) => (
          <Button
            key={c}
            fullWidth
            variant="light"
            mb="xs"
            onClick={() => {
              setGuess(false);
              setAnswer(c === photo.common ? 'Correct · ' + points + ' points' : 'Your guess · ' + c);
              setLevel(6);
            }}
          >
            {c}
          </Button>
        ))}
      </Modal>
    </div>
  );
}

export default function Honeycomb({ game, close }: { game: Game; close: () => void }) {
  const [index, setIndex] = useState(0);
  return (
    <Modal opened onClose={close} fullScreen padding={0} withCloseButton={false} aria-label="Honeycomb">
      <Round
        key={index}
        game={game}
        index={index}
        close={close}
        next={() => (index + 1 < game.length ? setIndex(index + 1) : close())}
      />
    </Modal>
  );
}
