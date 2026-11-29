/** The PixdeX cards at the start and the end of a video, and what a video draws over its frames. */
import type { FrameSource } from './capture';

export const CARD_MS = 1500;
/** The time in which the end card covers the last frame. */
const FADE_MS = 300;
const BACKGROUND = '#0b0d14';
/** The colours of the header gradient in `theme.ts`. */
const BRAND_STOPS = ['#1FB2BD', '#2563EB', '#7C3AED'];

type Context = OffscreenCanvasRenderingContext2D;

function paintCard(context: Context, size: number, alpha: number, subtitle?: string): void {
  context.globalAlpha = alpha;
  context.fillStyle = BACKGROUND;
  context.fillRect(0, 0, size, size);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const wide = context.createLinearGradient(size * 0.3, 0, size * 0.7, 0);
  BRAND_STOPS.forEach((color, i) => wide.addColorStop(i / (BRAND_STOPS.length - 1), color));
  context.fillStyle = wide;
  context.font = `700 ${Math.round(size * 0.12)}px 'Bricolage Grotesque', system-ui, sans-serif`;
  context.fillText('PixdeX', size / 2, size * (subtitle ? 0.47 : 0.5));
  if (subtitle) {
    context.fillStyle = '#dee2e6';
    context.font = `500 ${Math.round(size * 0.042)}px 'DM Sans', system-ui, sans-serif`;
    context.fillText(subtitle, size / 2, size * 0.58);
  }
  context.globalAlpha = 1;
}

/** The time of each face for a video whose last face also holds the end card. */
export const longerEnd = (holds: readonly number[], extra: number): number[] =>
  holds.map((ms, i) => (i === holds.length - 1 ? ms + extra : ms));

/**
 * A frame source that puts a card before and after the show of `source`. It draws on its own 2D canvas, because the
 * canvas of the source belongs to WebGPU.
 */
export function withCards(
  source: FrameSource,
  o: {
    showMs: number;
    introMs?: number;
    endMs?: number;
    /** A line under the name on the intro card. */
    subtitle?: string;
    /** Drawn over each frame of the show. `t` is the show time. */
    over?: (context: Context, t: number, size: number) => void;
    canvas?: (size: number) => OffscreenCanvas;
  }
): FrameSource {
  const size = source.canvas.width;
  const canvas = o.canvas?.(size) ?? new OffscreenCanvas(size, size);
  const context = canvas.getContext('2d')!;
  const { showMs, introMs = 0, endMs = 0 } = o;
  const frame = (t: number) => {
    source.draw(t);
    // In the same task as the draw: the WebGPU canvas keeps its picture only until then.
    context.drawImage(source.canvas, 0, 0);
    o.over?.(context, t, size);
  };
  return {
    canvas,
    draw(t) {
      if (t < introMs) return paintCard(context, size, 1, o.subtitle);
      const into = t - introMs;
      if (endMs === 0 || into < showMs) return frame(into);
      const alpha = Math.min(1, (into - showMs) / FADE_MS);
      if (alpha < 1) frame(showMs - 1);
      paintCard(context, size, alpha);
    },
    destroy: () => source.destroy(),
  };
}
