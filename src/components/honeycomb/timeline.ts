// Sixteen grids. No step is more than 1.35 times the one before it, so the picture sharpens a little at a time.
export const sizes = [5, 6, 8, 10, 12, 15, 19, 24, 30, 38, 48, 60, 76, 96, 120, 150];
export const STEP = 1500;
export const REVEAL = sizes.length * STEP;
export const TOTAL = REVEAL + 4000;
export const blocks = [
  ...sizes.map((_, i) => ({ start: i * STEP, ms: STEP, card: false })),
  { start: REVEAL, ms: TOTAL - REVEAL, card: true },
];
export function moment(t: number) {
  const level = Math.min(sizes.length, Math.floor(t / STEP));
  return { level, phase: (t - level * STEP) / 1000 };
}
