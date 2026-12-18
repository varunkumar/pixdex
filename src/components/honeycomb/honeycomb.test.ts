import { it, expect } from 'vitest';
import { moment, sizes, STEP, REVEAL, TOTAL } from './timeline';
it('gives sixteen ordered clues before the answer and supports backwards seeks', () => {
  expect(sizes).toHaveLength(16);
  expect(REVEAL).toBe(24000);
  expect(moment(0).level).toBe(0);
  expect(moment(TOTAL).level).toBe(16);
  expect(moment(REVEAL).level).toBe(sizes.length);
  expect(moment(REVEAL - 1).level).toBe(15);
  sizes.forEach((_, i) => expect(moment(i * STEP + 500)).toEqual({ level: i, phase: 0.5 }));
});

it('has no big jump between two clues, and the last grid is fine enough to nearly show the photo', () => {
  sizes.slice(1).forEach((n, i) => expect(n / sizes[i]).toBeLessThanOrEqual(1.35));
  expect(sizes[sizes.length - 1]).toBeGreaterThanOrEqual(150);
});

it('keeps the finest grid under the cell budget for a 3:2 photo', () => {
  // The board keeps the cells with |x| < width/2 and |y| < height/2 of the n by n lattice (see board.ts).
  const n = sizes[sizes.length - 1];
  const width = Math.min(6, 4 * 1.5);
  const height = width / 1.5;
  const longest = Math.max(width, height);
  const r = longest / (n * Math.sqrt(3));
  let cells = 0;
  for (let j = -n; j <= n; j++)
    for (let i = -n; i <= n; i++) {
      const x = (i + 0.5 * (Math.abs(j) % 2)) * Math.sqrt(3) * r;
      const y = j * 1.5 * r;
      if (Math.abs(x) < width / 2 && Math.abs(y) < height / 2) cells++;
    }
  expect(cells).toBeLessThan(25000);
});

it('chooses a full HD MP4 from the actual photo orientation', async () => {
  const { formats, VIDEO_MS } = await import('./video');
  expect(formats({ width: 800, height: 1200 })).toMatchObject([{ width: 1080, height: 1920 }]);
  for (const width of [1200, 1800])
    expect(formats({ width, height: 1200 })).toMatchObject([{ width: 1920, height: 1080 }]);
  expect(VIDEO_MS).toBe(TOTAL + 3000);
});
