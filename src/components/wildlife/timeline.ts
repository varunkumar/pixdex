export const sizes = [5, 7, 9, 12, 16, 22, 30, 42, 60, 90];
export const STEP = 2000;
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
