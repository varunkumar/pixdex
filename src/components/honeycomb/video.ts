import { withCards, CARD_MS } from '../../mosaic/cards';
import { TALL_CHOICES, WIDE_CHOICES } from '../../mosaic/support';
import { board } from './board';
import { TOTAL, REVEAL, moment, sizes } from './timeline';

export const VIDEO_MS = TOTAL + 2 * CARD_MS;
const landscape = WIDE_CHOICES.filter((c) => c.height === 1080);
export const formats = (image: { width: number; height: number }) =>
  image.height > image.width ? TALL_CHOICES : landscape;

// Draw the same grid as the player, at the encoder time. Never wait for a screen refresh.
export function videoFrames(
  { width, height }: { width: number; height: number },
  image: HTMLImageElement,
  round: { mode: 'species' | 'album'; answer: string; album: string }
) {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  const tall = height > width;
  const w = tall ? width : Math.round(width * 0.7);
  const h = tall ? Math.round(height * 0.68) : height;
  const scene = board(document.createElement('div'), image, false, { width: w, height: h });
  const bg = ctx.createRadialGradient(
    width * 0.65,
    height * 0.45,
    0,
    width * 0.65,
    height * 0.45,
    Math.max(width, height) * 0.7
  );
  bg.addColorStop(0, '#264942');
  bg.addColorStop(1, '#071613');
  const center = tall ? width / 2 : width * 0.19;
  const max = tall ? width * 0.9 : width * 0.33;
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
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(scene.draw(t), width - w, (height - h) / 2);
    text(answer ? 'SIGHTING REVEALED' : 'HONEYCOMB', tall ? 0.095 : 0.36, 36, '#ffca70', true);
    text(answer ? round.answer : round.mode === 'album' ? 'Guess the album' : 'Guess the animal', tall ? 0.15 : 0.48, tall ? 82 : 70, '#faf6e9', true);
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
      '#bcd0c6'
    );
  }
  return withCards(
    { canvas, draw, destroy: scene.dispose },
    { showMs: TOTAL, introMs: CARD_MS, endMs: CARD_MS, subtitle: 'Honeycomb' }
  );
}
