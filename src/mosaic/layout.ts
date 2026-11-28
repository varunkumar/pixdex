/** 0 to 255. */
export type Rgb = readonly [number, number, number];

export interface TileInstance {
  cell: number;
  photo: number;
  tint: Rgb;
}

const GREY: Rgb = [128, 128, 128];
/** Same as the agent face crop, so a cut from the thumbnail frames the face the same way. */
const CROP_PADDING = 1.6;
const LUMA_NOISE = 24;
// How many ranks a swap can look at. It grows for small sets, up to a limit that keeps the layout fast.
const SWAP_REACH = 64;
const MAX_SWAP_REACH = 600;
const PASSES = 2;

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

const luma = ([r, g, b]: Rgb) => 0.299 * r + 0.587 * g + 0.114 * b;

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
 * One tile for each grid cell. `tiles[i]` is instance i: its photo depends only on `usable` and `side`, so the same
 * tile moves from face to face. `colors[p]` is null while photo p loads.
 */
export function arrange(usable: number[], colors: (Rgb | null)[], target: Rgb[], side: number): TileInstance[] {
  if (usable.length === 0) return [];
  const count = side * side;
  const random = seeded(1);
  const photos = Array.from({ length: count }, (_, i) => usable[i % usable.length]);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [photos[i], photos[j]] = [photos[j], photos[i]];
  }

  // Dark photos go to dark cells. The noise lets photos of a similar colour mix.
  const weight = photos.map((photo) => luma(colors[photo] ?? GREY) + (random() * 2 - 1) * LUMA_NOISE);
  const byWeight = photos.map((_, i) => i).sort((a, b) => weight[a] - weight[b] || a - b);
  const byLuma = target.map((_, cell) => cell).sort((a, b) => luma(target[a]) - luma(target[b]) || a - b);

  const cells = new Array<number>(count);
  const shown = new Array<number>(count);
  byWeight.forEach((instance, rank) => {
    cells[instance] = byLuma[rank];
    shown[byLuma[rank]] = photos[instance];
  });

  const repeats = (cell: number, photo: number, other: number) => {
    const x = cell % side;
    return [x > 0 ? cell - 1 : -1, x < side - 1 ? cell + 1 : -1, cell - side, cell + side].some(
      (n) => n >= 0 && n < count && n !== other && shown[n] === photo
    );
  };
  const reach = Math.min(MAX_SWAP_REACH, Math.max(SWAP_REACH, Math.ceil((2 * count) / usable.length)));
  // One photo has nothing to swap with.
  for (let pass = 0; pass < (usable.length > 1 ? PASSES : 0); pass++) {
    for (let rank = 0; rank < count; rank++) {
      const a = byWeight[rank];
      if (!repeats(cells[a], photos[a], -1)) continue;
      // The nearest ranks first, on both sides, so the colour stays close.
      for (let step = 0; step < reach * 2; step++) {
        const next = rank + (step % 2 ? -1 : 1) * (1 + (step >> 1));
        const b = byWeight[next];
        if (b === undefined || photos[a] === photos[b]) continue;
        if (repeats(cells[b], photos[a], cells[a]) || repeats(cells[a], photos[b], cells[b])) continue;
        [cells[a], cells[b]] = [cells[b], cells[a]];
        [byWeight[rank], byWeight[next]] = [b, a];
        shown[cells[a]] = photos[a];
        shown[cells[b]] = photos[b];
        break;
      }
    }
  }
  return photos.map((photo, i) => ({ cell: cells[i], photo, tint: target[cells[i]] }));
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
