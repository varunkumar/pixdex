import { describe, expect, it } from 'vitest';
import { advance, blocks, clock, duration, faceOf, holdStart, momentAt, slotMs, videoDuration } from '../timeline';

describe('mosaic timeline', () => {
  it('has the lengths of the design', () => {
    expect([duration(1), duration(3), videoDuration(1), videoDuration(3)]).toEqual([7500, 23500, 7500, 21500]);
  });

  it('gives the intro, each hold and each movement', () => {
    expect(momentAt(0, 3)).toEqual({ kind: 'intro', progress: 0 });
    expect(momentAt(-5, 3)).toEqual({ kind: 'intro', progress: 0 });
    expect(momentAt(1250, 3)).toEqual({ kind: 'intro', progress: 0.5 });
    expect(momentAt(2500, 3)).toEqual({ kind: 'hold', face: 0 });
    expect(momentAt(8500, 3)).toEqual({ kind: 'move', from: 0, to: 1, progress: 0.5 });
    expect(momentAt(holdStart(2) + 6000, 3)).toEqual({ kind: 'move', from: 2, to: 0, progress: 0.5 });
  });

  it('holds the only face until the end and after it', () => {
    expect(momentAt(7500, 1)).toEqual({ kind: 'hold', face: 0 });
    expect(momentAt(99999, 1)).toEqual({ kind: 'hold', face: 0 });
  });

  it('loops to the end of the intro with more faces, and stops with one', () => {
    expect(advance(23400, 200, 3)).toBe(2600);
    expect(advance(2000, 100, 3)).toBe(2100);
    expect(advance(7400, 500, 1)).toBe(7500);
  });

  it('names the face of a movement by its half', () => {
    expect(faceOf({ kind: 'intro', progress: 0.9 })).toBe(0);
    expect(faceOf({ kind: 'hold', face: 2 })).toBe(2);
    expect(faceOf({ kind: 'move', from: 0, to: 1, progress: 0.49 })).toBe(0);
    expect(faceOf({ kind: 'move', from: 0, to: 1, progress: 0.5 })).toBe(1);
  });

  it('has one block for the intro and one for each person', () => {
    expect(blocks(2)).toEqual([
      { face: null, start: 0, ms: 2500 },
      { face: 0, start: 2500, ms: 7000 },
      { face: 1, start: 9500, ms: 7000 },
    ]);
    expect(blocks(1)[1]).toEqual({ face: 0, start: 2500, ms: 5000 });
  });

  it('takes the time for each person', () => {
    expect([duration(1, 12000), duration(3, 12000), videoDuration(3, 12000)]).toEqual([14500, 44500, 42500]);
    expect([holdStart(2, 3000), slotMs(3, 3000), slotMs(1, 3000)]).toEqual([12500, 5000, 3000]);
    expect(momentAt(14000, 3, 12000)).toEqual({ kind: 'hold', face: 0 });
    expect(momentAt(15500, 3, 12000)).toEqual({ kind: 'move', from: 0, to: 1, progress: 0.5 });
    expect(advance(44400, 200, 3, 12000)).toBe(2600);
    expect(blocks(2, 3000)[2]).toEqual({ face: 1, start: 7500, ms: 5000 });
  });

  it('takes a different time for each person', () => {
    const holds = [3000, 10000, 5000];
    expect([holdStart(0, holds), holdStart(1, holds), holdStart(2, holds)]).toEqual([2500, 7500, 19500]);
    expect([duration(3, holds), videoDuration(3, holds), slotMs(3, holds, 1)]).toEqual([26500, 24500, 12000]);
    expect(momentAt(17000, 3, holds)).toEqual({ kind: 'hold', face: 1 });
    expect(momentAt(18500, 3, holds)).toEqual({ kind: 'move', from: 1, to: 2, progress: 0.5 });
    expect(momentAt(99999, 3, holds)).toEqual({ kind: 'move', from: 2, to: 0, progress: 1 });
    expect(advance(26400, 200, 3, holds)).toBe(2600);
    expect(blocks(3, holds).map((b) => b.ms)).toEqual([2500, 5000, 12000, 7000]);
  });

  it('writes a time', () => {
    expect([clock(0), clock(4999), clock(61000)]).toEqual(['0:00', '0:04', '1:01']);
  });
});
