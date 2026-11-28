import { describe, expect, it } from 'vitest';
import { showReducer, startShow, type Show, type ShowEvent } from '../show';

const unready = (over: Partial<Parameters<typeof startShow>[0]> = {}) =>
  startShow({ faces: 3, face: 0, paused: false, reduced: false, skipIntro: false, now: 0, ...over });
/** The stage has drawn its first layout. */
const start = (over: Partial<Parameters<typeof startShow>[0]> = {}) => showReducer(unready(over), { type: 'ready' });
const run = (show: Show, ...events: ShowEvent[]) => events.reduce(showReducer, show);
const tick = (now: number): ShowEvent => ({ type: 'tick', now });
/** At rest since 0, so the next face change is due at 8000. */
const rest = (over: Partial<Parameters<typeof startShow>[0]> = {}) =>
  run(start({ skipIntro: true, ...over }), { type: 'progress', share: 1, now: 0 });

describe('mosaic show timing', () => {
  it('does not start the flight before the stage is ready', () => {
    const show = unready();
    expect(run(show, { type: 'progress', share: 1, now: 100 }, tick(60000))).toBe(show);
    const ready = showReducer(show, { type: 'ready' });
    expect(showReducer(ready, { type: 'ready' })).toBe(ready);
    expect(showReducer(ready, { type: 'progress', share: 1, now: 100 }).phase).toBe('intro');
  });

  it('counts a new layout at rest as a movement', () => {
    const show = rest();
    const moving = showReducer(show, { type: 'move', now: 500 });
    expect(moving).toMatchObject({ phase: 'morph', face: 0, since: 500 });
    expect(showReducer(moving, tick(2299))).toBe(moving);
    expect(showReducer(moving, tick(2300)).phase).toBe('rest');
    const loading = start();
    expect(showReducer(loading, { type: 'move', now: 5 })).toBe(loading);
  });

  it('starts the flight at 60% of the pictures', () => {
    const show = start();
    expect(showReducer(show, { type: 'progress', share: 0.59, now: 100 })).toBe(show);
    expect(showReducer(show, { type: 'progress', share: 0.6, now: 100 }).phase).toBe('intro');
  });

  it('starts the flight after 3 seconds without pictures', () => {
    const show = start();
    expect(showReducer(show, tick(2999))).toBe(show);
    expect(showReducer(show, tick(3000)).phase).toBe('intro');
  });

  it('ends the intro after 3.5 seconds, or at once on skip', () => {
    const intro = run(start(), { type: 'progress', share: 1, now: 100 });
    expect(showReducer(intro, tick(3599))).toBe(intro);
    expect(showReducer(intro, tick(3600)).phase).toBe('rest');
    expect(showReducer(intro, { type: 'skip', now: 200 }).phase).toBe('rest');
  });

  it.each([{ skipIntro: true }, { reduced: true }])('goes straight to rest with %o', (over) => {
    expect(run(start(over), { type: 'progress', share: 1, now: 0 }).phase).toBe('rest');
  });

  it('moves to the next face after 8 seconds and rests 1.8 seconds later', () => {
    const show = rest();
    expect(showReducer(show, tick(7999))).toBe(show);
    const morph = showReducer(show, tick(8000));
    expect(morph).toMatchObject({ phase: 'morph', face: 1 });
    expect(showReducer(morph, tick(9799))).toBe(morph);
    const next = showReducer(morph, tick(9800));
    expect(next.phase).toBe('rest');
    expect(showReducer(next, tick(17799))).toBe(next);
    expect(showReducer(next, tick(17800)).face).toBe(2);
  });

  it('goes from the last face to the first', () => {
    expect(showReducer(rest({ face: 2 }), tick(8000)).face).toBe(0);
  });

  it.each([{ faces: 1 }, { paused: true }, { reduced: true }])('does not advance with %o', (over) => {
    const show = rest(over);
    expect(showReducer(show, tick(100000))).toBe(show);
  });

  it('waits while busy, then 3 seconds more', () => {
    const busy = showReducer(rest(), { type: 'busy', busy: true, now: 1000 });
    expect(showReducer(busy, tick(60000))).toBe(busy);
    expect(showReducer(busy, { type: 'busy', busy: true, now: 2000 })).toBe(busy);
    const free = showReducer(busy, { type: 'busy', busy: false, now: 60000 });
    expect(showReducer(free, tick(62999))).toBe(free);
    expect(showReducer(free, tick(63000)).face).toBe(1);
  });

  it('pauses, and waits 8 seconds after play', () => {
    const paused = showReducer(rest(), { type: 'pause', now: 1000 });
    expect(paused.paused).toBe(true);
    const play = showReducer(paused, { type: 'pause', now: 20000 });
    expect(showReducer(play, tick(27999))).toBe(play);
    expect(showReducer(play, tick(28000)).face).toBe(1);
  });

  it('changes face on request, also when paused', () => {
    const paused = rest({ paused: true });
    expect(showReducer(paused, { type: 'go', face: 2, now: 5 })).toMatchObject({ phase: 'morph', face: 2 });
    expect(showReducer(paused, { type: 'step', by: -1, now: 5 })).toMatchObject({ phase: 'morph', face: 2 });
    expect(showReducer(rest({ face: 2 }), { type: 'step', by: 1, now: 5 }).face).toBe(0);
    expect(showReducer(paused, { type: 'go', face: 0, now: 5 })).toBe(paused);
    expect(showReducer(paused, { type: 'go', face: 3, now: 5 })).toBe(paused);
  });

  it('asks for a morph with reduced motion too', () => {
    expect(showReducer(rest({ reduced: true }), { type: 'step', by: 1, now: 5 }).phase).toBe('morph');
  });

  it('only changes the face while pictures load', () => {
    expect(showReducer(start(), { type: 'go', face: 1, now: 5 })).toMatchObject({ phase: 'loading', face: 1, since: 0 });
  });

  it('keeps the face inside a new number of faces', () => {
    expect(showReducer(rest({ face: 2 }), { type: 'faces', faces: 2, face: 5, now: 5 })).toMatchObject({ faces: 2, face: 1 });
    const show = rest();
    expect(showReducer(show, { type: 'faces', faces: 3, face: 0, now: 5 })).toBe(show);
  });

  it('replays the intro on the same face', () => {
    expect(showReducer(rest({ face: 1 }), { type: 'replay', now: 50 })).toMatchObject({ phase: 'intro', face: 1, since: 50 });
    expect(showReducer(rest({ reduced: true }), { type: 'replay', now: 50 }).phase).toBe('rest');
  });

  it('ignores skip outside the intro', () => {
    const show = rest();
    expect(showReducer(show, { type: 'skip', now: 5 })).toBe(show);
  });
});
