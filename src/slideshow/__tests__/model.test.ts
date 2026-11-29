import { afterEach, describe, expect, it } from 'vitest';
import { INTRO_MS } from '../../mosaic/timeline';
import { pickPhotos, type PoolPhoto } from '../pick';
import { random } from '../random';
import { readSlideshow, writeSlideshow } from '../settings';
import { lengthsFor, PER_SCENE, playerHolds, SCENE_MS, sceneAt, scenesFor, showMs, slideSpans, stepScene, videoHolds } from '../timeline';

const pool = (groups: number, each: number): PoolPhoto[] =>
  Array.from({ length: groups * each }, (_, i) => ({
    id: `p${i}`, hash: `h${i}`, bucket: Math.floor(i / each), rank: (i % each) + 1,
  }));

describe('random', () => {
  it('gives the same number for the same keys, from 0 to below 1', () => {
    expect(random(1, 2, 3)).toBe(random(1, 2, 3));
    expect(random(1, 2, 3)).not.toBe(random(1, 2, 4));
    const many = Array.from({ length: 1000 }, (_, i) => random(7, i));
    expect(Math.min(...many)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...many)).toBeLessThan(1);
    expect(many.reduce((a, b) => a + b) / 1000).toBeCloseTo(0.5, 1);
  });
});

describe('pickPhotos', () => {
  it('repeats with a seed, changes with another, and never repeats a photo', () => {
    const all = pool(100, 9);
    const first = pickPhotos(all, 100, 1);
    expect(pickPhotos(all, 100, 1)).toEqual(first);
    expect(pickPhotos(all, 100, 2)).not.toEqual(first);
    expect(new Set(first.map((p) => p.id)).size).toBe(100);
  });

  it('takes turns over the groups and keeps the pool order', () => {
    const picked = pickPhotos(pool(100, 9), 300, 3);
    expect(picked).toHaveLength(300);
    const perGroup = new Map<number, number>();
    for (const p of picked) perGroup.set(p.bucket, (perGroup.get(p.bucket) ?? 0) + 1);
    expect([...perGroup.values()]).toEqual(Array(100).fill(3));
    const order = picked.map((p) => Number(p.id.slice(1)));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('covers the whole range with fewer places than groups', () => {
    const picked = pickPhotos(pool(100, 9), 20, 4);
    const groups = picked.map((p) => p.bucket);
    expect(new Set(groups).size).toBe(20);
    expect(Math.min(...groups)).toBeLessThan(5);
    expect(Math.max(...groups)).toBeGreaterThan(94);
  });

  it('fills the places from one group, and gives all of a small pool', () => {
    expect(pickPhotos(pool(1, 9), 9, 1)).toHaveLength(9);
    expect(pickPhotos(pool(2, 3), 100, 1)).toHaveLength(6);
    expect(pickPhotos([], 10, 1)).toEqual([]);
  });

  it('prefers a better rank', () => {
    let best = 0;
    let worst = 0;
    for (let seed = 0; seed < 300; seed++) {
      const [one] = pickPhotos(pool(1, 9), 1, seed);
      if (one.rank === 1) best++;
      if (one.rank === 9) worst++;
    }
    expect(best).toBeGreaterThan(worst * 2);
  });
});

describe('slideshow time', () => {
  it('gives 10 scenes for each minute, and fewer for a small album', () => {
    expect([scenesFor(1, 900), scenesFor(2, 900), scenesFor(3, 900)]).toEqual([10, 20, 30]);
    expect(scenesFor(1, 12)).toBe(2);
    expect(scenesFor(3, 250)).toBe(25);
    expect(PER_SCENE).toBe(10);
    expect(SCENE_MS).toBe(6000);
  });

  it('offers a length only when the album can fill more than the one below', () => {
    expect(lengthsFor(12)).toEqual([1]);
    expect(lengthsFor(100)).toEqual([1]);
    expect(lengthsFor(101)).toEqual([1, 2]);
    expect(lengthsFor(200)).toEqual([1, 2]);
    expect(lengthsFor(201)).toEqual([1, 2, 3]);
  });

  it('counts the intro, the scenes and the two cards', () => {
    expect(showMs(10)).toBe(INTRO_MS + 60_000);
    expect(playerHolds(10)).toEqual([60_000]);
    expect(videoHolds(10)).toEqual([63_000]);
  });

  it('names the scene of a time, and steps between scenes', () => {
    expect(sceneAt(0, 10).index).toBe(0);
    expect(sceneAt(0, 10).progress).toBeLessThan(0);
    expect(sceneAt(INTRO_MS + 9000, 10)).toEqual({ index: 1, progress: 0.5 });
    expect(sceneAt(showMs(10), 10)).toEqual({ index: 9, progress: 1 });
    expect(stepScene(INTRO_MS + 9000, 1, 10)).toBe(INTRO_MS + 12_000);
    expect(stepScene(INTRO_MS + 9000, -1, 10)).toBe(INTRO_MS);
    expect(stepScene(INTRO_MS + 10, -1, 10)).toBe(INTRO_MS);
    expect(stepScene(showMs(10), 1, 10)).toBe(INTRO_MS + 9 * SCENE_MS);
  });

  it('covers the show after the intro with music parts and no gap', () => {
    const spans = slideSpans(showMs(10));
    expect(spans[0].start).toBe(INTRO_MS);
    spans.slice(1).forEach((s, i) => expect(s.start).toBeCloseTo(spans[i].start + spans[i].ms));
    expect(spans[spans.length - 1].start + spans[spans.length - 1].ms).toBeCloseTo(showMs(10));
    for (const s of spans) expect(Math.abs(s.ms - 8000)).toBeLessThan(2000);
  });
});

describe('slideshow settings', () => {
  afterEach(() => window.localStorage.clear());

  it('saves the choices of each viewer', () => {
    expect(readSlideshow('a@x')).toBeNull();
    writeSlideshow('a@x', { look: 'river', minutes: 2, track: 'forever' });
    expect(readSlideshow('a@x')).toEqual({ look: 'river', minutes: 2, track: 'forever' });
    expect(readSlideshow('b@x')).toBeNull();
    expect(JSON.parse(window.localStorage.getItem('pixdex.slideshow.show')!)['a@x'].look).toBe('river');
  });

  it('uses the defaults for bad values, and never throws', () => {
    window.localStorage.setItem('pixdex.slideshow.show', JSON.stringify({ 'a@x': { look: 'x', minutes: 9, track: 'y' } }));
    expect(readSlideshow('a@x')).toEqual({ look: 'drift', minutes: 1, track: null });
    window.localStorage.setItem('pixdex.slideshow.show', '{');
    expect(readSlideshow('a@x')).toBeNull();
  });
});
