import { describe, expect, it } from 'vitest';
import { advance, blocks, clock, duration, faceOf, holdStart, momentAt, videoDuration } from '../timeline';

describe('mosaic timeline', () => {
  it('has the lengths of the design', () => {
    expect([duration(1), duration(3), videoDuration(1), videoDuration(3)]).toEqual([7500, 21100, 7500, 19900]);
  });

  it('gives the intro, each hold and each movement', () => {
    expect(momentAt(0, 3)).toEqual({ kind: 'intro', progress: 0 });
    expect(momentAt(-5, 3)).toEqual({ kind: 'intro', progress: 0 });
    expect(momentAt(1250, 3)).toEqual({ kind: 'intro', progress: 0.5 });
    expect(momentAt(2500, 3)).toEqual({ kind: 'hold', face: 0 });
    expect(momentAt(8100, 3)).toEqual({ kind: 'move', from: 0, to: 1, progress: 0.5 });
    expect(momentAt(holdStart(2) + 5600, 3)).toEqual({ kind: 'move', from: 2, to: 0, progress: 0.5 });
  });

  it('holds the only face until the end and after it', () => {
    expect(momentAt(7500, 1)).toEqual({ kind: 'hold', face: 0 });
    expect(momentAt(99999, 1)).toEqual({ kind: 'hold', face: 0 });
  });

  it('loops to the end of the intro with more faces, and stops with one', () => {
    expect(advance(21000, 200, 3)).toBe(2600);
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
      { face: 0, start: 2500, ms: 6200 },
      { face: 1, start: 8700, ms: 6200 },
    ]);
    expect(blocks(1)[1]).toEqual({ face: 0, start: 2500, ms: 5000 });
  });

  it('writes a time', () => {
    expect([clock(0), clock(4999), clock(61000)]).toEqual(['0:00', '0:04', '1:01']);
  });
});
