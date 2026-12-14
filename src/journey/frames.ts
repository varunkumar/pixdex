import type { StyleSpecification } from 'maplibre-gl';
import type { FrameSource } from '../mosaic/capture';
import { originalPath } from '../services/originals';
import { cameraAt, STAGE } from './camera';
import { buildOverlay, drawOverlay, type OverlayText } from './overlay';
import { buildTimeline } from './timeline';
import type { JourneyData, LngLat } from './types';

/** The tiles of a view did not load in time. The editor makes the video again on the plain style. */
export class TilesFailed extends Error {
  constructor() {
    super('The map tiles did not load.');
    this.name = 'TilesFailed';
  }
}

/** The part of a MapLibre map that the video uses. */
export interface VideoMap {
  jumpTo(camera: { center: LngLat; zoom: number; bearing: number; pitch: number }): unknown;
  redraw(): unknown;
  loaded(): boolean;
  areTilesLoaded(): boolean;
  on(type: string, fn: () => void): unknown;
  off(type: string, fn: () => void): unknown;
  getCanvas(): HTMLCanvasElement;
  project(p: LngLat): { x: number; y: number };
  remove(): void;
}

type Picture = CanvasImageSource & { width: number; height: number };

export interface FrameOptions {
  text: OverlayText;
  /** The vehicles and the thumbnails, as the stage has them. */
  images: Map<string, HTMLImageElement>;
  style: StyleSpecification | Promise<StyleSpecification>;
  /** The longest wait for the tiles of one frame. */
  tileMs?: number;
  /** Gets the original of a pick, or null to keep its thumbnail. */
  loadOriginal?: (id: string) => Promise<Picture | null>;
  makeMap?: (style: StyleSpecification, pixelRatio: number) => Promise<VideoMap> | VideoMap;
  makeCanvas?: (width: number, height: number) => OffscreenCanvas;
}

const TILE_MS = 15_000;
/** As the slideshow: an original with no answer by now keeps its thumbnail. */
const SLOW_MS = 30_000;
const MAX_ORIGINALS = 20;
/** Originals load two at a time: a decoded one can be 100 MB. */
const PARALLEL = 2;
/** The width of an original in the video. A card is at most a third of the frame. */
const ORIGINAL_PX = 720;
/** A check in case no map event comes. A hidden tab makes it slower, not wrong. */
const POLL_MS = 500;

async function fetchOriginal(id: string): Promise<Picture | null> {
  const slow = AbortSignal.timeout(SLOW_MS);
  try {
    const answer = await fetch(originalPath(id), { signal: slow });
    if (!answer.ok) return null;
    const file = await answer.blob();
    // createImageBitmap does not read SVG (the mock pictures): the thumbnail stays.
    if (file.type.includes('svg')) return null;
    return await createImageBitmap(file, { resizeWidth: ORIGINAL_PX, resizeQuality: 'high' });
  } catch {
    return null;
  }
}

/**
 * A second map, off the screen, at the stage size in CSS pixels. Its pixel ratio gives the video size, so the labels
 * have the same size as on the stage.
 */
async function offscreenMap(style: StyleSpecification, pixelRatio: number): Promise<VideoMap> {
  const maplibregl = await import('maplibre-gl');
  await import('../map/maplibreWorker');
  const container = document.createElement('div');
  container.setAttribute('aria-hidden', 'true');
  Object.assign(container.style, { position: 'fixed', left: '-10000px', top: '0', width: `${STAGE.w}px`, height: `${STAGE.h}px` });
  document.body.appendChild(container);
  const map = new maplibregl.Map({
    container,
    style,
    interactive: false,
    attributionControl: false,
    pixelRatio,
    fadeDuration: 0,
    maxPitch: 85,
    canvasContextAttributes: { preserveDrawingBuffer: true },
  });
  const remove = map.remove.bind(map);
  return Object.assign(map, {
    remove() {
      remove();
      container.remove();
    },
  }) as unknown as VideoMap;
}

/** Resolves at the next map event or check, and rejects with TilesFailed after `until`. */
function wake(map: VideoMap, until: number): Promise<void> {
  return new Promise((done, fail) => {
    const finish = (error?: Error) => {
      map.off('data', on);
      map.off('error', on);
      clearTimeout(poll);
      clearTimeout(limit);
      if (error) fail(error);
      else done();
    };
    const on = () => finish();
    map.on('data', on);
    map.on('error', on);
    const poll = setTimeout(on, POLL_MS);
    const limit = setTimeout(() => finish(new TilesFailed()), Math.max(0, until - Date.now()));
  });
}

/** Draws until the view has all its tiles. A draw asks for the tiles of the view; an event says that more came. */
async function settle(map: VideoMap, tileMs: number): Promise<void> {
  const until = Date.now() + tileMs;
  for (;;) {
    map.redraw();
    if (map.loaded() && map.areTilesLoaded()) return;
    await wake(map, until);
  }
}

/** The journey at a video size (9:16). `t` is in milliseconds of the show. */
export function createJourneyFrames(data: JourneyData, size: { width: number; height: number }, o: FrameOptions): FrameSource {
  const { width, height } = size;
  const scale = width / STAGE.w;
  const canvas = o.makeCanvas?.(width, height) ?? new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  const timeline = buildTimeline(data);
  const tileMs = o.tileMs ?? TILE_MS;
  const loadOriginal = o.loadOriginal ?? fetchOriginal;
  const sharp = new Map<string, Picture>();
  let map: VideoMap | null = null;
  let start: Promise<void> | null = null;
  let gone = false;

  const loadOriginals = async () => {
    const ids = [...new Set(data.stops.flatMap((s) => s.picks.map((p) => p.photoId)))].slice(0, MAX_ORIGINALS);
    const next = async () => {
      for (let id = ids.shift(); id !== undefined; id = ids.shift()) {
        const picture = await loadOriginal(id);
        if (picture) sharp.set(id, picture);
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, next));
  };
  const begin = async () => {
    const style = await o.style;
    const made = await (o.makeMap ?? offscreenMap)(style, scale);
    if (gone) return made.remove();
    map = made;
    await Promise.all([loadOriginals(), ...[...o.images.values()].map((img) => img.decode?.().catch(() => undefined))]);
  };
  const ready = (): Map<string, Picture> => {
    const m = new Map<string, Picture>();
    o.images.forEach((img, id) => {
      if (img.complete && img.naturalWidth > 0) m.set(id, img);
    });
    sharp.forEach((picture, id) => m.set(id, picture));
    return m;
  };

  return {
    canvas,
    async prepare(t) {
      await (start ??= begin());
      if (!map) return;
      const f = cameraAt(data, timeline, t / 1000);
      map.jumpTo({ center: f.center, zoom: f.zoom, bearing: f.bearing, pitch: f.pitch });
      await settle(map, tileMs);
    },
    draw(t) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, width, height);
      if (!map) return;
      ctx.drawImage(map.getCanvas(), 0, 0, width, height);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      const m = map;
      const project = (p: LngLat): [number, number] => {
        const q = m.project(p);
        return [q.x, q.y];
      };
      const s = t / 1000;
      drawOverlay(ctx, buildOverlay(cameraAt(data, timeline, s), data, project, o.text, s), ready());
    },
    destroy() {
      gone = true;
      map?.remove();
      map = null;
      sharp.forEach((picture) => {
        if ('close' in picture && typeof picture.close === 'function') picture.close();
      });
      sharp.clear();
    },
  };
}
