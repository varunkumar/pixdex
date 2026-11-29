import { describe, expect, it } from 'vitest';
import { barsFor, partNotes } from '../score';
import { TRACKS } from '../tracks';

const ids = TRACKS.map((t) => t.id);
const phrase = (index: number, ms: number, last = false) => ({ kind: 'phrase' as const, index, ms, last });

describe('mosaic score', () => {
  it('fits a whole number of bars to every time', () => {
    expect([barsFor('sunshine', 7000), barsFor('forever', 7000), barsFor('celebration', 7000)]).toEqual([3, 3, 4]);
    for (const id of ids)
      for (let ms = 3000; ms <= 17000; ms += 1000) {
        const nominal = 7000 / barsFor(id, 7000);
        const bar = ms / barsFor(id, ms);
        expect(bar / nominal).toBeGreaterThan(0.75);
        expect(bar / nominal).toBeLessThan(1.35);
      }
  });

  it('starts every phrase at its start and ends its starts inside the phrase', () => {
    for (const id of ids)
      for (const ms of [3000, 7000, 17000]) {
        const notes = partNotes(id, phrase(1, ms));
        expect(Math.min(...notes.map((n) => n.at))).toBe(0);
        expect(Math.max(...notes.map((n) => n.at))).toBeLessThan(ms / 1000);
      }
  });

  it('has four different phrases that repeat', () => {
    for (const id of ids) {
      const four = [0, 1, 2, 3].map((i) => JSON.stringify(partNotes(id, phrase(i, 7000))));
      expect(new Set(four).size).toBe(4);
      expect(JSON.stringify(partNotes(id, phrase(5, 7000)))).toBe(four[1]);
    }
  });

  it('ends the last phrase with a chord and no later start', () => {
    for (const id of ids) {
      const notes = partNotes(id, phrase(2, 5000, true));
      const bar = 5 / barsFor(id, 5000);
      expect(Math.max(...notes.map((n) => n.at))).toBeLessThan(5 - bar + 0.5);
      expect(notes).not.toEqual(partNotes(id, phrase(2, 5000)));
    }
  });

  it('has an opening of 2.5 s, and no drums in Forever', () => {
    for (const id of ids) expect(Math.max(...partNotes(id, { kind: 'intro' }).map((n) => n.at))).toBeLessThan(2.5);
    const drums = [0, 1, 2, 3].flatMap((i) => partNotes('forever', phrase(i, 7000))).filter((n) => ['kick', 'clap', 'hat'].includes(n.voice));
    expect(drums).toEqual([]);
  });

  it('has a flute track and a track of Indian drums', () => {
    expect(TRACKS.map((t) => t.name)).toEqual(['Sunshine', 'Forever', 'Celebration', 'Serenity', 'Festival']);
    const voices = (id: 'serenity' | 'festival') =>
      new Set([0, 1, 2, 3].flatMap((i) => partNotes(id, phrase(i, 7000))).map((n) => n.voice));
    expect([...voices('serenity')].sort()).toEqual(['flute', 'manjira', 'pad', 'tanpura']);
    for (const voice of ['dhol', 'tak', 'tabla', 'bayan'] as const) expect(voices('festival')).toContain(voice);
  });

  it('slides the flute into a near note', () => {
    const flute = partNotes('serenity', phrase(0, 7000)).filter((n) => n.voice === 'flute');
    expect(flute[0].from).toBeUndefined();
    expect(flute[1].from).toBe(flute[0].midi);
  });
});
