import { useEffect, useMemo, useRef, useState } from 'react';
import { ActionIcon, Group, Slider, Text } from '@mantine/core';
import { MdPause, MdPlayArrow } from 'react-icons/md';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { cameraAt, STAGE } from '../../journey/camera';
import { buildOverlay, drawOverlay, type OverlayText } from '../../journey/overlay';
import { pickStyle, type StyleProvider } from '../../journey/services';
import { ATTRIBUTION, plainStyle } from '../../journey/style';
import { buildTimeline } from '../../journey/timeline';
import { vehicleSvg, walkerSvg, WALK_SWINGS } from '../../journey/vehicles';
import type { JourneyData, LngLat } from '../../journey/types';

type Img = HTMLImageElement;

const svgImage = (svg: string): Img => {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  return img;
};

interface Props {
  data: JourneyData;
  title: string;
  /** The line under the title, for example the dates. */
  sub?: string;
  /** Thumbnail URL for each picked photo id. */
  photos: Record<string, string>;
  /** Called when Play starts, so the editor can save first. */
  onPlay?: () => void;
  /** The map provider that answered (for the service status line). */
  onProvider?: (provider: StyleProvider) => void;
}

/** The journey on a tilted map, 360 x 640 like the video, with play, pause and a time slider. */
export function JourneyStage({ data, title, sub = '', photos, onPlay, onProvider }: Props) {
  const mapEl = useRef<HTMLDivElement>(null);
  const canvasEl = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const providerRef = useRef(onProvider);
  useEffect(() => {
    providerRef.current = onProvider;
  }, [onProvider]);
  const [t, setT] = useState(0);
  const tRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const timeline = useMemo(() => buildTimeline(data), [data]);
  const theme = data.look.theme;

  // Vehicle images in the chosen colours, and the photo thumbnails. A redraw follows each load.
  const [loaded, setLoaded] = useState(0);
  const images = useMemo(() => {
    const m = new Map<string, Img>();
    const { colors, car } = data.look;
    m.set(car, svgImage(vehicleSvg(car, colors.car)));
    m.set('plane', svgImage(vehicleSvg('plane', colors.plane)));
    WALK_SWINGS.forEach((s, i) => m.set(`walk${i}`, svgImage(walkerSvg(colors.walk, s))));
    for (const [id, url] of Object.entries(photos)) {
      const img = new Image();
      img.src = url;
      m.set(id, img);
    }
    return m;
  }, [data.look, photos]);
  useEffect(() => {
    const bump = () => setLoaded((n) => n + 1);
    images.forEach((img) => img.addEventListener('load', bump));
    return () => images.forEach((img) => img.removeEventListener('load', bump));
  }, [images]);

  // One map for the life of the stage. It starts on the plain style, so it shows at once with no network.
  useEffect(() => {
    if (!mapEl.current) return;
    const map = new maplibregl.Map({
      container: mapEl.current,
      style: plainStyle(theme),
      interactive: false,
      attributionControl: { compact: true, customAttribution: ATTRIBUTION },
      maxPitch: 85,
    });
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
    void pickStyle(theme).then(({ provider, style }) => {
      if (!live) return;
      mapRef.current?.setStyle(style);
      providerRef.current?.(provider);
    });
    return () => {
      live = false;
    };
  }, [theme]);

  // The clock: a frame moves the time while playing, and stops at the end.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      tRef.current = Math.min(tRef.current + dt, timeline.total);
      setT(tRef.current);
      if (tRef.current >= timeline.total) setPlaying(false);
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, timeline.total]);

  const text: OverlayText = useMemo(() => {
    const km = data.legs.reduce((n, l) => n + l.km, 0);
    const n = data.stops.length;
    return { title, sub, outro: `${n} ${n === 1 ? 'stop' : 'stops'} · ${Math.round(km).toLocaleString('en-US')} km` };
  }, [data, title, sub]);

  // Draw the frame: move the camera, then draw the overlay with the new projection.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const frame = cameraAt(data, timeline, t);
    map.jumpTo({ center: frame.center, zoom: frame.zoom, bearing: frame.bearing, pitch: frame.pitch });
    const canvas = canvasEl.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== STAGE.w * dpr) {
      canvas.width = STAGE.w * dpr;
      canvas.height = STAGE.h * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, STAGE.w, STAGE.h);
    const project = (p: LngLat): [number, number] => {
      const q = map.project(p);
      return [q.x, q.y];
    };
    const ready = new Map([...images].filter(([, img]) => img.complete && img.naturalWidth > 0));
    drawOverlay(ctx, buildOverlay(frame, data, project, text, t), ready);
  }, [data, timeline, t, images, loaded, text]);

  const toggle = () => {
    if (!playing && t >= timeline.total) {
      tRef.current = 0;
      setT(0);
    }
    if (!playing) onPlay?.();
    setPlaying((p) => !p);
  };

  return (
    <div>
      <div style={{ position: 'relative', width: STAGE.w, height: STAGE.h, borderRadius: 12, overflow: 'hidden', margin: '0 auto' }}>
        <div ref={mapEl} style={{ position: 'absolute', inset: 0 }} />
        <canvas ref={canvasEl} style={{ position: 'absolute', inset: 0, width: STAGE.w, height: STAGE.h, pointerEvents: 'none' }} />
      </div>
      <Group gap="xs" mt="xs" wrap="nowrap" style={{ width: STAGE.w, margin: '8px auto 0' }}>
        <ActionIcon variant="light" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
          {playing ? <MdPause /> : <MdPlayArrow />}
        </ActionIcon>
        <Slider
          style={{ flex: 1 }}
          min={0}
          max={timeline.total}
          step={0.05}
          value={t}
          label={null}
          onChange={(v) => {
            setPlaying(false);
            tRef.current = v;
            setT(v);
          }}
          aria-label="Time"
        />
        <Text size="xs" c="dimmed" style={{ fontVariantNumeric: 'tabular-nums' }}>{`${t.toFixed(1)} / ${timeline.total.toFixed(1)} s`}</Text>
      </Group>
    </div>
  );
}
