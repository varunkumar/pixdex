import { describe, expect, it } from 'vitest';
import { renderPart, renderShow, renderSpans } from '../synth';
import { SAMPLE_RATE, TRACKS } from '../tracks';

const loudest = (data: Float32Array) => data.reduce((max, v) => Math.max(max, Math.abs(v)), 0);

describe('mosaic synth', () => {
  it('renders a part with its tail, loud enough and without clipping', () => {
    for (const { id } of TRACKS) {
      const sound = renderPart(id, { kind: 'phrase', index: 0, ms: 3000, last: false });
      expect(sound.left).toHaveLength(6 * SAMPLE_RATE);
      expect(sound.right).toHaveLength(6 * SAMPLE_RATE);
      expect(loudest(sound.left)).toBeGreaterThan(0.2);
      expect(loudest(sound.left)).toBeLessThanOrEqual(1);
    }
  }, 60_000);

  it('gives the same sound each time', () => {
    const part = { kind: 'intro' as const };
    expect(renderPart('celebration', part).left).toEqual(renderPart('celebration', part).left);
  });

  it('renders the sound of a whole video, quiet at its end', () => {
    const sound = renderShow('sunshine', 2, 3000);
    // 2.5 s of intro, 5 s for the first face, 3 s for the last one.
    expect(sound.left).toHaveLength(10.5 * SAMPLE_RATE);
    expect(Math.abs(sound.left[sound.left.length - 1])).toBeLessThan(0.001);
    expect(loudest(sound.left.subarray(8 * SAMPLE_RATE, 9 * SAMPLE_RATE))).toBeGreaterThan(0.05);
  });

  it('fits the sound of a video to each time', () => {
    expect(renderShow('sunshine', 2, [4000, 3000]).left).toHaveLength(11.5 * SAMPLE_RATE);
  });

  it('never clips, also with the final chord', () => {
    for (const { id } of TRACKS)
      for (const hold of [3000, 7000]) {
        const sound = renderShow(id, 2, hold);
        expect(Math.max(loudest(sound.left), loudest(sound.right))).toBeLessThan(0.99);
      }
  }, 60_000);
});

describe('renderSpans', () => {
  it('has the length of the show and ends in silence', () => {
    const sound = renderSpans('sunshine', [{ start: 2500, ms: 3000 }, { start: 5500, ms: 3000 }], 8500);
    expect(sound.left).toHaveLength(Math.round((8500 * SAMPLE_RATE) / 1000));
    expect(Math.abs(sound.left[sound.left.length - 1])).toBeLessThan(0.001);
    expect(sound.left.some((v) => Math.abs(v) > 0.01)).toBe(true);
  });
});
