import { describe, expect, it, vi } from 'vitest';
import { createPlayer, MAX_STEP_MS, RESUME_MS, type Player } from '../player';
import { duration, holdStart } from '../timeline';

const make = (o: Partial<Parameters<typeof createPlayer>[0]> = {}) =>
  createPlayer({ faces: 3, t: 0, paused: false, reduced: false, ...o });
const run = (p: Player, from: number, to: number) => {
  for (let now = from; now <= to; now += 50) p.tick(now);
};

describe('mosaic player', () => {
  it('uses the times of the design', () => {
    expect([RESUME_MS, MAX_STEP_MS]).toEqual([1000, 100]);
  });

  it('waits for the start', () => {
    const p = make();
    run(p, 0, 1000);
    expect(p.get().t).toBe(0);
    expect(p.running(1000)).toBe(false);
  });

  it('moves with the ticks', () => {
    const p = make();
    p.start(0);
    run(p, 0, 1000);
    expect(p.get()).toMatchObject({ t: 1000, started: true });
    expect(p.running(1000)).toBe(true);
  });

  it('does not leap after a long gap', () => {
    const p = make();
    p.start(0);
    p.tick(60000);
    expect(p.get().t).toBe(100);
  });

  it('stops while busy and waits 1 s after', () => {
    const p = make();
    p.start(0);
    p.setBusy(true, 0);
    run(p, 0, 1000);
    expect(p.get().t).toBe(0);
    expect(p.running(1000)).toBe(false);
    p.setBusy(false, 1000);
    run(p, 1050, 1950);
    expect(p.get().t).toBe(0);
    expect(p.running(1950)).toBe(true);
    run(p, 2000, 2500);
    expect(p.get().t).toBeGreaterThan(0);
  });

  it('plays at once after play or a seek, also during a wait', () => {
    const p = make();
    p.start(0);
    p.hold(5000, 0);
    p.seek(100, 0);
    run(p, 50, 200);
    expect(p.get().t).toBe(300);
    p.hold(5000, 200);
    p.toggle(200);
    p.toggle(200);
    run(p, 250, 300);
    expect(p.get().t).toBe(400);
  });

  it('keeps the longer of two waits', () => {
    const p = make();
    p.start(0);
    p.hold(500, 0);
    p.hold(100, 0);
    run(p, 50, 450);
    expect(p.get().t).toBe(0);
  });

  it('stops at the end with one face, and play starts again', () => {
    const p = make({ faces: 1, t: 7450 });
    p.start(0);
    run(p, 0, 200);
    expect(p.get()).toMatchObject({ t: 7500, paused: true });
    p.toggle(300);
    expect(p.get()).toMatchObject({ t: 0, paused: false });
  });

  it('jumps to a person and steps around', () => {
    const p = make();
    p.goTo(2, 0);
    expect(p.get().t).toBe(holdStart(2));
    p.step(1, 0);
    expect(p.get().t).toBe(holdStart(0));
    p.step(-1, 0);
    expect(p.get().t).toBe(holdStart(2));
  });

  it('stays still with reduced motion', () => {
    const p = make({ reduced: true });
    expect(p.get()).toMatchObject({ t: holdStart(0), paused: true });
    p.start(0);
    p.toggle(0);
    run(p, 0, 1000);
    expect(p.get()).toMatchObject({ t: holdStart(0), paused: true });
    expect(make({ reduced: true, t: holdStart(1) }).get().t).toBe(holdStart(1));
  });

  it('shows only finished faces with reduced motion, also after a seek', () => {
    const p = make({ reduced: true });
    p.seek(100, 0);
    expect(p.get().t).toBe(holdStart(0));
    p.seek(8500, 0);
    expect(p.get().t).toBe(holdStart(1));
    p.seek(holdStart(2) + 5100, 0);
    expect(p.get().t).toBe(holdStart(2));
    expect(make({ reduced: true, t: 8500 }).get().t).toBe(holdStart(1));
  });

  it('restores a saved time and pause, inside the range', () => {
    expect(make({ t: 8000, paused: true }).get()).toMatchObject({ t: 8000, paused: true });
    expect(make({ t: 1e9 }).get().t).toBe(duration(3) - 1);
  });

  it('keeps a valid time when a person goes', () => {
    const p = make({ t: holdStart(2) });
    p.setFaces(2, 0, 0);
    expect(p.get()).toMatchObject({ t: 2500, faces: 2 });
    expect(p.get().t).toBeLessThan(duration(2));
  });

  it('keeps the time if the face stays, and in the intro', () => {
    const p = make({ t: 9000 });
    p.setFaces(2, 1, 0);
    expect(p.get().t).toBe(9000);
    const intro = make({ t: 1000 });
    intro.setFaces(2, 0, 0);
    expect(intro.get().t).toBe(1000);
  });

  it('does not advance while scrubbing, and seek clamps', () => {
    const p = make();
    p.start(0);
    p.setScrubbing(true, 0);
    run(p, 0, 500);
    expect(p.get().t).toBe(0);
    p.seek(-5, 500);
    expect(p.get().t).toBe(0);
    p.seek(1e9, 500);
    expect(p.get().t).toBe(duration(3) - 1);
    p.setScrubbing(false, 500);
    expect(p.get().scrubbing).toBe(false);
  });

  it('tells listeners only about changes', () => {
    const p = make({ paused: true });
    p.start(0);
    const listener = vi.fn();
    const stop = p.subscribe(listener);
    const before = p.get();
    run(p, 0, 500);
    p.setBusy(false, 500);
    p.seek(0, 500);
    expect(listener).not.toHaveBeenCalled();
    expect(p.get()).toBe(before);
    p.toggle(500);
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    p.toggle(500);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('changes the time for each person and keeps the place', () => {
    const p = make({ t: holdStart(1) + 2500 });
    p.setHolds([10000, 10000, 10000], 0);
    expect(p.get()).toMatchObject({ holds: [10000, 10000, 10000], t: holdStart(1, 10000) + 5000 });
    p.seek(holdStart(2, 10000) + 11000, 0);
    p.setHolds([3000, 3000, 3000], 0);
    expect(p.get().t).toBe(holdStart(2, 3000) + 4000);
    p.seek(1000, 0);
    p.setHolds([8000, 8000, 8000], 0);
    expect(p.get().t).toBe(1000);
  });

  it('stays on a finished face when the time changes with reduced motion', () => {
    const p = make({ reduced: true, t: holdStart(2) });
    p.setHolds([9000, 9000, 9000], 0);
    expect(p.get().t).toBe(holdStart(2, 9000));
  });

  it('uses the time for each person from the start', () => {
    const p = make({ holds: 4000, t: 999999 });
    expect(p.get().t).toBe(duration(3, 4000) - 1);
    p.goTo(1, 0);
    expect(p.get().t).toBe(holdStart(1, 4000));
  });

  it('tells if the time moves now', () => {
    const p = make({ faces: 1 });
    expect(p.playing(0)).toBe(false);
    p.start(0);
    expect(p.playing(0)).toBe(true);
    p.hold(500, 0);
    expect(p.playing(100)).toBe(false);
    expect(p.playing(600)).toBe(true);
    p.toggle(600);
    expect(p.playing(700)).toBe(false);
  });

  it('keeps the place when only the time of an earlier person changes', () => {
    const p = make({ t: holdStart(2) + 1000 });
    p.setHolds([12000, 5000, 5000], 0);
    expect(p.get().t).toBe(holdStart(2, [12000, 5000, 5000]) + 1000);
  });

  it('takes the times of the new people with a change of people', () => {
    const p = make({ faces: 2, holds: [3000, 9000], t: holdStart(1, [3000, 9000]) + 100 });
    p.setFaces(3, 1, 0, [3000, 9000, 4000]);
    expect(p.get()).toMatchObject({ faces: 3, holds: [3000, 9000, 4000], t: 7600 });
    p.setFaces(2, 0, 0, [9000, 4000]);
    expect(p.get()).toMatchObject({ faces: 2, t: holdStart(0) });
  });
});
