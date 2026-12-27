import { describe, expect, test } from 'vitest';
import { Director, type Change } from '../src/director';
import type { MusicState } from '../src/music/tracker';

const SCENES = ['ink', 'swarm', 'dahlia', 'passage'];
const STEP = 1 / 20;

interface Event { at: number; change: Change; beat: number }
/** Runs the director over `seconds` of music at 120 BPM. */
function run(director: Director, seconds: number, opts: { locked?: boolean; drops?: number[] } = {}): Event[] {
  const events: Event[] = [];
  let drop = 0;
  for (let i = 0; i * STEP < seconds; i++) {
    const at = i * STEP;
    drop = opts.drops?.some((d) => Math.abs(d - at) < STEP / 2) ? 1 : drop * 0.97;
    const locked = opts.locked ?? true;
    const beat = locked ? Math.floor(at * 2 + 1e-6) : 0;
    const change = director.update({ dt: STEP, beatCount: beat, locked, drop, intensity: 0.8 } as MusicState);
    if (change) events.push({ at, change, beat });
  }
  return events;
}

describe('director', () => {
  test('changes scene on phrase boundaries, at least 20 seconds apart', () => {
    const events = run(new Director(SCENES), 200);
    expect(events.length).toBeGreaterThan(4);
    for (const e of events) {
      expect(e.beat % 32).toBe(0);
      expect(e.change.blend).toBe(4);
    }
    for (let i = 1; i < events.length; i++) expect(events[i].at - events[i - 1].at).toBeGreaterThanOrEqual(20);
  });

  test('cuts on a drop, even soon after a phrase change', () => {
    const [first] = run(new Director(SCENES), 60);
    const events = run(new Director(SCENES), first.at + 12, { drops: [first.at + 10] });
    expect(events).toHaveLength(2);
    expect(events[1].at).toBeCloseTo(first.at + 10, 1);
    expect(events[1].change.blend).toBe(0.4);
  });

  test('does not cut twice for drops close together', () => {
    const events = run(new Director(SCENES), 19, { drops: [10, 14] });
    expect(events).toHaveLength(1);
  });

  test('without a beat, drifts on every 45 seconds', () => {
    const events = run(new Director(SCENES), 100, { locked: false });
    expect(events.map((e) => Math.round(e.at))).toEqual([45, 90]);
    expect(events[0].change.blend).toBe(6);
  });

  test('never repeats a scene or a palette, and visits every scene', () => {
    const events = run(new Director(SCENES), 600);
    for (let i = 1; i < events.length; i++) {
      expect(events[i].change.scene).not.toBe(events[i - 1].change.scene);
      expect(events[i].change.palette).not.toBe(events[i - 1].change.palette);
    }
    expect(new Set(events.map((e) => e.change.scene)).size).toBe(4);
  });

  test('stays put when automatic changes are off', () => {
    const director = new Director(SCENES);
    director.auto = false;
    expect(run(director, 200, { drops: [50] })).toEqual([]);
  });

  test('a chosen scene arrives at once and is left alone for a while', () => {
    const director = new Director(SCENES);
    run(director, 15);
    director.choose('passage');
    const events = run(director, 15);
    expect(events).toHaveLength(1);
    expect(events[0].at).toBe(0);
    expect(events[0].change.scene).toBe('passage');
    expect(events[0].change.blend).toBeLessThanOrEqual(1.5);
  });

  test('choosing the scene already showing does nothing', () => {
    const director = new Director(SCENES);
    director.choose(director.scene);
    expect(run(director, 5)).toEqual([]);
  });
});
