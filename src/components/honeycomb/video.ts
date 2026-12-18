import { withCards, CARD_MS } from '../../mosaic/cards';
import { TALL_CHOICES, WIDE_CHOICES } from '../../mosaic/support';
import { board } from './board';
import { TOTAL, REVEAL, moment, sizes } from './timeline';

export const VIDEO_MS = TOTAL + 2 * CARD_MS;
const landscape = WIDE_CHOICES.filter((c) => c.height === 1080);
export const formats = (image: { width: number; height: number }) =>
  image.height > image.width ? TALL_CHOICES : landscape;

/** The Mantine colours of the page for each theme: body, stage (`default-hover`), text, dimmed text and the aurora accent. */
const LOOK = {
  light: { body: '#ffffff', stage: '#f8f9fa', text: '#000000', dimmed: '#868e96', accent: '#0E8F9A' },
  dark: { body: '#242424', stage: '#3b3b3b', text: '#c9c9c9', dimmed: '#828282', accent: '#3FC6CF' },
};

// Draw the same grid as the player, at the encoder time. Never wait for a screen refresh.
export function videoFrames(
  { width, height }: { width: number; height: number },
  image: HTMLImageElement,
  round: { mode: 'species' | 'album'; answer: string; album: string },
  scheme: 'light' | 'dark' = 'light'
) {
  const look = LOOK[scheme];
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  const tall = height > width;
  const w = tall ? width : Math.round(width * 0.66);
  const h = tall ? Math.round(height * 0.68) : height;
  // The stage panel of the page, with a margin on the sides that touch the edge of the video.
  const m = Math.round(Math.min(width, height) * 0.03);
  const panel = { x: tall ? m : width - w, y: (height - h) / 2 + m, w: tall ? w - 2 * m : w - m, h: h - 2 * m };
  const scene = board(document.createElement('div'), image, false, { width: panel.w, height: panel.h }, scheme);
  const center = tall ? width / 2 : (width - w) / 2;
  const max = tall ? width * 0.9 : width - w - 2 * m;
  function text(value: string, y: number, size: number, color: string, heading = false) {
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    ctx.font = heading
      ? `700 ${size}px 'Bricolage Grotesque', system-ui, sans-serif`
      : `500 ${size}px 'DM Sans', system-ui, sans-serif`;
    ctx.fillText(value, center, y * height, max);
  }
  let held = -1;
  function draw(t: number) {
    const { level, phase } = moment(t);
    const answer = t >= REVEAL;
    // Still frames share the last completed image.
    if (held === level) return;
    if (phase >= 1.4) held = level;
    ctx.fillStyle = look.body;
    ctx.fillRect(0, 0, width, height);
    // The stage of the page: a rounded panel behind the board.
    ctx.fillStyle = look.stage;
    ctx.beginPath();
    ctx.roundRect(panel.x, panel.y, panel.w, panel.h, Math.round(Math.min(width, height) * 0.02));
    ctx.fill();
    ctx.drawImage(scene.draw(t), panel.x, panel.y);
    text(answer ? 'SIGHTING REVEALED' : 'HONEYCOMB', tall ? 0.095 : 0.36, 36, look.accent, true);
    text(answer ? round.answer : round.mode === 'album' ? 'Guess the album' : 'Guess the animal', tall ? 0.15 : 0.48, tall ? 82 : 70, look.text, true);
    text(
      answer
        ? round.mode === 'album'
          ? ''
          : round.album
        : level === sizes.length - 1
          ? 'Last chance!'
          : 'Clue ' + (level + 1) + ' of ' + sizes.length,
      tall ? 0.87 : 0.59,
      45,
      look.dimmed
    );
  }
  return withCards(
    { canvas, draw, destroy: scene.dispose },
    { showMs: TOTAL, introMs: CARD_MS, endMs: CARD_MS, subtitle: 'Honeycomb' }
  );
}
