import { Text } from '@mantine/core';
import { CARD_MS } from '../../mosaic/cards';
import * as maplibregl from 'maplibre-gl';
import '../../map/maplibreWorker';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { MdFullscreen, MdFullscreenExit, MdPause, MdPlayArrow } from 'react-icons/md';
import { cameraAt, STAGE } from '../../journey/camera';
import { journeyImages } from '../../journey/images';
import { buildOverlay, drawOverlay, overlayText } from '../../journey/overlay';
import { pickStyle, type StyleProvider } from '../../journey/services';
import { creditOf, plainStyle } from '../../journey/style';
import { barBlocks, buildTimeline, musicSpans } from '../../journey/timeline';
import type { JourneyData, JourneyLook, LngLat, Pace } from '../../journey/types';
import { createSoundtrack, type Soundtrack } from '../../mosaic/music/soundtrack';
import type { TrackId } from '../../mosaic/music/tracks';
import { createPlayer, type Player } from '../../mosaic/player';
import { clock, INTRO_MS } from '../../mosaic/timeline';
import { Control } from '../mosaic/MosaicControls';
import { MusicPanel } from '../mosaic/ShowControls';
import { useFullView } from '../mosaic/useFullView';
import { StylePanel, TimePanel } from './JourneyPanels';

interface Props {
  data: JourneyData;
  title: string;
  /** The line under the title, for example the dates. */
  sub?: string;
  /** The days of the journey, for the closing card. */
  days?: number | null;
  /** Thumbnail URL for each picked photo id. */
  photos: Record<string, string>;
  track: TrackId | null;
  /** Called in the tap itself, so the browser allows the sound. */
  onTrack: (track: TrackId | null) => void;
  onLook: (look: JourneyLook) => void;
  onPace: (pace: Pace) => void;
  /** Called when Play starts, so the editor can save first. */
  onPlay?: () => void;
  /** The map provider that answered (for the service status line). */
  onProvider?: (provider: StyleProvider) => void;
}

/** The player holds the whole journey in one hold after the mosaic intro, so its time is the video time. */
const holdsOf = (totalMs: number) => [Math.max(0, totalMs - INTRO_MS)];

/** The journey on a tilted map, 360 x 640 like the video, with the show player bar: play, timeline, music, look, time and full screen. */
export function JourneyStage(props: Props) {
  const { data, title, sub = '', days = null, photos, track, onProvider } = props;
  const showEl = useRef<HTMLDivElement>(null);
  const mapEl = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasEl = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const providerRef = useRef(onProvider);
  useEffect(() => {
    providerRef.current = onProvider;
  }, [onProvider]);
  const [provider, setProvider] = useState<StyleProvider | null>(null);
  const timeline = useMemo(() => buildTimeline(data), [data]);
  const totalMs = Math.round(timeline.total * 1000);
  const theme = data.look.theme;

  const [player] = useState(() => createPlayer({ faces: 1, t: 0, paused: true, reduced: false, holds: holdsOf(totalMs) }));
  useEffect(() => player.setHolds(holdsOf(totalMs), Date.now()), [player, totalMs]);
  useEffect(() => player.start(Date.now()), [player]);
  const view = useFullView(showEl);
  // The preview keeps the camera flight, but a viewer who asks for reduced motion gets no pin hop.
  const [still] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // The music follows the parts of the journey: the intro, each stop with its leg, and the outro.
  const spans = useMemo(() => musicSpans(timeline), [timeline]);
  const spansRef = useRef(spans);
  useEffect(() => {
    spansRef.current = spans;
  }, [spans]);
  const soundtrack = useRef<Soundtrack | null>(null);
  useEffect(() => {
    const made = createSoundtrack(player, { spans: () => spansRef.current });
    soundtrack.current = made;
    return () => made.destroy();
  }, [player]);
  useEffect(() => soundtrack.current!.setTrack(track), [track, player]);

  // Vehicle images in the chosen colours, and the photo thumbnails. A redraw follows each load.
  const [loaded, setLoaded] = useState(0);
  const images = useMemo(() => journeyImages(data.look, photos), [data.look, photos]);
  useEffect(() => {
    const bump = () => setLoaded((n) => n + 1);
    images.forEach((img) => img.addEventListener('load', bump));
    return () => images.forEach((img) => img.removeEventListener('load', bump));
  }, [images]);

  // In full screen the stage grows to fit, and both canvases draw at the larger size.
  const [fit, setFit] = useState(1);
  useEffect(() => {
    const el = showEl.current;
    if (!view.full || !el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => setFit(Math.min(entry.contentRect.width / STAGE.w, entry.contentRect.height / STAGE.h)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [view.full]);
  const scale = view.full ? fit : 1;

  // One map for the life of the stage. It starts on the plain style, so it shows at once with no network.
  useEffect(() => {
    if (!mapEl.current) return;
    const map = new maplibregl.Map({ container: mapEl.current, style: plainStyle(theme), interactive: false, attributionControl: false, maxPitch: 85 });
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // The theme effect below changes the style.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let live = true;
    void pickStyle(theme).then(({ provider: found, style }) => {
      if (!live) return;
      mapRef.current?.setStyle(style);
      setProvider(found);
      providerRef.current?.(found);
    });
    return () => {
      live = false;
    };
  }, [theme]);

  useEffect(() => {
    mapRef.current?.setPixelRatio?.((window.devicePixelRatio || 1) * scale);
  }, [scale]);

  const credit = provider ? creditOf(provider) : null;
  const text = useMemo(() => overlayText(data, title, sub, { days, credit }), [data, title, sub, days, credit]);

  // The frame loop: it moves the player time and draws while the player runs, and once after each change.
  const latest = useRef({ data, timeline, images, text, scale });
  const request = useRef(() => {});
  useEffect(() => {
    latest.current = { data, timeline, images, text, scale };
    request.current();
  }, [data, timeline, images, loaded, text, scale]);
  useEffect(() => {
    let frame = 0;
    const paint = () => {
      const { data: d, timeline: tl, images: imgs, text: txt, scale: k } = latest.current;
      const map = mapRef.current;
      if (!map) return;
      const t = Math.min(player.get().t / 1000, tl.total);
      const cam = cameraAt(d, tl, t);
      map.jumpTo({ center: cam.center, zoom: cam.zoom, bearing: cam.bearing, pitch: cam.pitch });
      const canvas = canvasEl.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      const ratio = (window.devicePixelRatio || 1) * k;
      if (canvas.width !== Math.round(STAGE.w * ratio)) {
        canvas.width = Math.round(STAGE.w * ratio);
        canvas.height = Math.round(STAGE.h * ratio);
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, STAGE.w, STAGE.h);
      const project = (p: LngLat): [number, number] => {
        const q = map.project(p);
        return [q.x, q.y];
      };
      const ready = new Map([...imgs].filter(([, img]) => img.complete && img.naturalWidth > 0));
      drawOverlay(ctx, buildOverlay(cam, d, project, txt, t, { still }), ready);
    };
    // While the browser skips the stage (off screen, `content-visibility: auto`), there is nothing to draw.
    let skipped = false;
    const loop = () => {
      frame = 0;
      if (document.hidden || skipped) return;
      player.tick(Date.now());
      paint();
      if (player.running(Date.now())) request.current();
    };
    request.current = () => {
      frame ||= requestAnimationFrame(loop);
    };
    request.current();
    const unsubscribe = player.subscribe(() => request.current());
    const wake = () => request.current();
    const onSkip = (event: Event) => {
      skipped = (event as ContentVisibilityAutoStateChangeEvent).skipped;
      if (!skipped) request.current();
    };
    const frameEl = frameRef.current;
    document.addEventListener('visibilitychange', wake);
    frameEl?.addEventListener('contentvisibilityautostatechange', onSkip);
    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', wake);
      frameEl?.removeEventListener('contentvisibilityautostatechange', onSkip);
      cancelAnimationFrame(frame);
      request.current = () => {};
    };
  }, [player, still]);

  const blocks = useMemo(() => barBlocks(timeline), [timeline]);

  return (
    <div ref={showEl} className="pdx-mosaic-show pdx-journey-show" data-full={view.full || undefined} data-quiet={view.quiet || undefined}>
      <div ref={frameRef} className="pdx-journey-frame" role="img" aria-label={mapLabel(title, data)} style={{ width: STAGE.w, height: STAGE.h, transform: scale === 1 ? undefined : `scale(${scale})` }}>
        <div ref={mapEl} style={{ position: 'absolute', inset: 0 }} />
        <canvas ref={canvasEl} style={{ position: 'absolute', inset: 0, width: STAGE.w, height: STAGE.h, pointerEvents: 'none' }} />
      </div>
      <JourneyBar
        player={player}
        blocks={blocks}
        onPlay={props.onPlay}
        actions={
          <>
            <MusicPanel
              track={track}
              onChange={(next) => {
                // In the tap itself: a browser allows sound only then.
                soundtrack.current!.setTrack(next);
                props.onTrack(next);
              }}
            />
            <StylePanel look={data.look} onLook={props.onLook} />
            {/* The video adds a PixdeX card at each end. */}
            <TimePanel pace={data.pace} total={timeline.total + (2 * CARD_MS) / 1000} onPace={props.onPace} />
            <Control label={view.full ? 'Exit full screen' : 'Full screen'} onClick={view.toggle}>
              {view.full ? <MdFullscreenExit size={24} /> : <MdFullscreen size={24} />}
            </Control>
          </>
        }
      />
    </div>
  );
}

/** The text of the drawn map for screen readers: the canvas shows the title and the stop names, so say them. */
function mapLabel(title: string, data: JourneyData): string {
  const stops = data.stops.map((s, i) => `${i + 1} ${s.name}`).join(', ');
  return `Journey map: ${title}. Stops: ${stops}.`;
}

/** The show player bar of a journey: the timeline on its own row, then play, the time and the actions. */
function JourneyBar(props: { player: Player; blocks: { start: number; ms: number; card: boolean }[]; onPlay?: () => void; actions: ReactNode }) {
  const { player, blocks } = props;
  const state = useSyncExternalStore(player.subscribe, player.get);
  const total = blocks.reduce((sum, b) => sum + b.ms, 0);
  const t = Math.min(state.t, total);
  const scrub = (on: boolean) => () => player.setScrubbing(on, Date.now());
  return (
    <div className="pdx-mosaic-bar pdx-slideshow-bar pdx-journey-bar">
      <div className="pdx-mosaic-timeline" style={{ '--played': `${total ? (t / total) * 100 : 0}%` } as CSSProperties}>
        <div className="pdx-mosaic-blocks" aria-hidden>
          {blocks.map((b) => (
            <span key={b.start} data-card={b.card || undefined} style={{ flexGrow: b.ms }} />
          ))}
        </div>
        <input
          type="range"
          aria-label="Timeline"
          aria-valuetext={`${clock(t)} of ${clock(total)}`}
          min={0}
          max={total}
          step={1}
          value={Math.round(t)}
          onChange={(event) => player.seek(Number(event.currentTarget.value), Date.now())}
          onPointerDown={(event) => {
            // The end of the drag comes here, also outside the timeline.
            event.currentTarget.setPointerCapture?.(event.pointerId);
            player.setScrubbing(true, Date.now());
          }}
          onPointerUp={scrub(false)}
          onPointerCancel={scrub(false)}
          onLostPointerCapture={scrub(false)}
        />
      </div>
      <Control
        label={state.paused ? 'Play' : 'Pause'}
        onClick={() => {
          if (state.paused) props.onPlay?.();
          player.toggle(Date.now());
        }}
      >
        {state.paused ? <MdPlayArrow size={26} /> : <MdPause size={26} />}
      </Control>
      <Text size="xs" c="gray.3" className="pdx-mosaic-time">
        {clock(t)} / {clock(total)}
      </Text>
      <div className="pdx-mosaic-actions">{props.actions}</div>
    </div>
  );
}
