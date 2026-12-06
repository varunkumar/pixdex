import { afterEach, describe, expect, it } from 'vitest';
import { INTRO_MS } from '../../mosaic/timeline';
import { random } from '../random';
import { readSlideshow, writeSlideshow } from '../settings';
import {
  PER_SCENE, playerHolds, SCENE_MS, sceneAt, scenesFor, showMs, slideSpans, stepScene, stillCount, stillTime, videoHolds,
} from '../timeline';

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

describe('slideshow time', () => {
  it('gives one scene of 12 s for each 4 photos', () => {
    expect([scenesFor(4), scenesFor(5), scenesFor(16), scenesFor(20)]).toEqual([1, 2, 4, 5]);
    expect(PER_SCENE).toBe(4);
    expect(SCENE_MS).toBe(12_000);
  });

  it('has one still moment for each scene', () => {
    expect([stillCount(4), stillCount(7), stillCount(20)]).toEqual([1, 2, 5]);
    expect(stillTime(0)).toBe(INTRO_MS + 3000);
    expect(stillTime(2)).toBe(INTRO_MS + 27_000);
  });

  it('counts the intro, the scenes and the two cards', () => {
    expect(showMs(5)).toBe(INTRO_MS + 60_000);
    expect(playerHolds(5)).toEqual([60_000]);
    expect(videoHolds(5)).toEqual([63_000]);
  });

  it('names the scene of a time, and steps between scenes', () => {
    expect(sceneAt(0, 10).index).toBe(0);
    expect(sceneAt(0, 10).progress).toBeLessThan(0);
    expect(sceneAt(INTRO_MS + 18_000, 10)).toEqual({ index: 1, progress: 0.5 });
    expect(sceneAt(showMs(10), 10)).toEqual({ index: 9, progress: 1 });
    expect(stepScene(INTRO_MS + 18_000, 1, 10)).toBe(INTRO_MS + 24_000);
    expect(stepScene(INTRO_MS + 18_000, -1, 10)).toBe(INTRO_MS);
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
    writeSlideshow('a@x', { look: 'river', track: 'forever' });
    expect(readSlideshow('a@x')).toEqual({ look: 'river', track: 'forever' });
    expect(readSlideshow('b@x')).toBeNull();
    expect(JSON.parse(window.localStorage.getItem('pixdex.slideshow.show')!)['a@x'].look).toBe('river');
  });

  it('uses the defaults for bad values, and never throws', () => {
    window.localStorage.setItem('pixdex.slideshow.show', JSON.stringify({ 'a@x': { look: 'x', track: 'y' } }));
    expect(readSlideshow('a@x')).toEqual({ look: 'drift', track: null });
    window.localStorage.setItem('pixdex.slideshow.show', '{');
    expect(readSlideshow('a@x')).toBeNull();
  });
});
