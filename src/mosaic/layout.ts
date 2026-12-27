import { oklch, paletteFromRgb } from '../../shared/colors';

/** 0 to 255. */
export type Rgb = readonly [number, number, number];

/** The colours of one tile picture: its average, and its dominant colours with their parts of it (sum 1). */
export interface TileColor {
  mean: Rgb;
  main: { rgb: Rgb; share: number }[];
}

export interface TileInstance {
  cell: number;
  photo: number;
  tint: Rgb;
}

const GREY: Rgb = [128, 128, 128];
/** Same as the agent face crop, so a cut from the thumbnail frames the face the same way. */
const CROP_PADDING = 1.6;
/** Colour error counts this many times more than light error, so a tile keeps the hue of its cell. */
const HUE_WEIGHT = 4;
/** How much the dominant colours count beside the average. A two-colour photo can average to a colour it lacks. */
const MAIN_WEIGHT = 0.25;
/** The price of one more use of a photo, per fair share of uses. A higher value repeats photos more equally. */
const REPEAT_COST = 0.016;
/** Lets photos of a similar colour mix. */
const COST_NOISE = 0.001;

export function gridFor(viewportWidth: number): number {
  return viewportWidth < 700 ? 64 : 100;
}

export function colorsFromPixels(rgba: Uint8ClampedArray): Rgb[] {
  return Array.from({ length: rgba.length / 4 }, (_, i): Rgb => [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]]);
}

export function averageColor(rgba: Uint8ClampedArray): Rgb {
  const sum = [0, 0, 0];
  for (let i = 0; i < rgba.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += rgba[i + c];
  const pixels = rgba.length / 4 || 1;
  return [Math.round(sum[0] / pixels), Math.round(sum[1] / pixels), Math.round(sum[2] / pixels)];
}

/** The colours of a square sample of `side` pixels (RGBA). The dominant colours use the method of color search. */
export function tileColor(rgba: Uint8ClampedArray, side: number): TileColor {
  const palette = paletteFromRgb(rgba, side, side, 4);
  const total = palette.reduce((sum, c) => sum + c.share, 0);
  const main = palette.map((c) => ({
    rgb: [1, 3, 5].map((i) => parseInt(c.hex.slice(i, i + 2), 16)) as unknown as Rgb,
    share: c.share / total,
  }));
  return { mean: averageColor(rgba), main };
}

/** OKLab, so equal distances look about equally different. */
function lab([r, g, b]: Rgb): [number, number, number] {
  const [L, C, h] = oklch(r, g, b);
  const turn = (h * Math.PI) / 180;
  return [L, C * Math.cos(turn), C * Math.sin(turn)];
}

function distance(a: readonly number[], b: readonly number[]): number {
  return (a[0] - b[0]) ** 2 + HUE_WEIGHT * ((a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
}

/** Small seeded generator, so the same photos always give the same mosaic. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

/**
 * One tile for each grid cell. `tiles[i]` is the tile of cell i. Each cell takes the photo with the nearest colour, so
 * a photo can repeat more than others, and a photo that fits no cell does not show. Each use raises the price of the
 * next one, and no photo is next to itself (when there are enough photos). `colors[p]` is null while photo p loads.
 * Cost: cells times photos (10,000 by 400 at most).
 */
export function arrange(usable: number[], colors: (TileColor | null)[], target: Rgb[], side: number): TileInstance[] {
  if (usable.length === 0) return [];
  const count = side * side;
  const random = seeded(1);
  const unknown = lab(GREY);
  const options = usable.map((photo) => {
    const color = colors[photo];
    return {
      photo,
      mean: color ? lab(color.mean) : unknown,
      main: color ? color.main.map((m) => ({ lab: lab(m.rgb), share: m.share })) : [],
    };
  });
  const uses = new Array<number>(options.length).fill(0);
  const price = (REPEAT_COST * options.length) / count;
  const shown = new Array<number>(count).fill(-1);

  // A random order, so no part of the picture gets the first pick of all photos.
  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (const cell of order) {
    const wanted = lab(target[cell]);
    const x = cell % side;
    const left = x > 0 ? shown[cell - 1] : -1;
    const right = x < side - 1 ? shown[cell + 1] : -1;
    const up = cell >= side ? shown[cell - side] : -1;
    const down = cell + side < count ? shown[cell + side] : -1;
    let best = 0;
    let least = Infinity;
    for (let i = 0; i < options.length; i++) {
      const option = options[i];
      let cost = distance(wanted, option.mean) + price * uses[i] + random() * COST_NOISE;
      // The parts below only add, so a photo that is already too costly needs no more work.
      if (cost >= least) continue;
      for (const part of option.main) cost += MAIN_WEIGHT * part.share * distance(wanted, part.lab);
      // A neighbour with the same photo is the last choice.
      if (i === left || i === right || i === up || i === down) cost += 1000;
      if (cost < least) {
        least = cost;
        best = i;
      }
    }
    shown[cell] = best;
    uses[best] += 1;
  }
  return shown.map((i, cell) => ({ cell, photo: options[i].photo, tint: target[cell] }));
}

/** Square cut in pixels around a face box (fractions of the picture), kept inside the picture. */
export function portraitCut(
  bbox: { x: number; y: number; w: number; h: number },
  width: number,
  height: number
): { x: number; y: number; side: number } {
  const side = Math.max(1, Math.round(Math.min(width, height, Math.max(bbox.w * width, bbox.h * height) * CROP_PADDING)));
  const inside = (centre: number, length: number) => Math.round(Math.min(Math.max(0, centre - side / 2), length - side));
  return { x: inside((bbox.x + bbox.w / 2) * width, width), y: inside((bbox.y + bbox.h / 2) * height, height), side };
}
