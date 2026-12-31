import { describe, expect, test } from 'vitest';
import { Director, type Change, type Listing } from '../src/director';
import { SCENES as library } from '../src/scenes';
import type { MusicState } from '../src/music/tracker';

const SCENES: Listing[] = [
  { name: 'ink', group: 'a' }, { name: 'swarm', group: 'b' }, { name: 'dahlia', group: 'a' }, { name: 'passage', group: 'b' },
];
const MANY: Listing[] = Array.from({ length: 18 }, (_, i) => ({ name: `s${i}`, group: 'abc'[i % 3], calm: i === 4 || i === 11 }));
/** The same numbers every time. */
const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const STEP = 1 / 20;

const music = (beat: number, locked = true, drop = 0) =>
  ({ dt: 0.05, phrase: Math.floor(beat / 32), phraseBeat: beat % 32, locked, drop, intensity: 0.8 }) as MusicState;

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
    const change = director.update(music(beat, locked, drop), STEP);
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

  test('keeps time on a machine that draws four frames a second', () => {
    const director = new Director(SCENES);
    const at: number[] = [];
    for (let t = 0; t < 100; t += 0.25) {
      // The scenes' own step is capped, so it says less time has passed than really has.
      if (director.update(music(Math.floor(t * 2)), 0.25)) at.push(t);
    }
    expect(at).toEqual([32, 64, 96]);
  });

  test('a stalled frame does not lose a phrase change', () => {
    const director = new Director(SCENES);
    const step = (beatCount: number, seconds: number) => director.update(music(beatCount), seconds);
    expect(step(63, 31.5)).toBeNull();
    expect(step(65, 1)).not.toBeNull();
  });

  test('coming back halfway through a phrase does not change scene', () => {
    const director = new Director(SCENES);
    const step = (beatCount: number, seconds: number) => director.update(music(beatCount), seconds);
    step(63, 31.5);
    expect(step(80, 8)).toBeNull();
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

  test('shows every scene before any comes round again', () => {
    for (let seed = 1; seed < 20; seed++) {
      const shown = ['s0', ...run(new Director(MANY, dice(seed)), 32 * 40, {}).map((e) => e.change.scene)];
      expect(new Set(shown.slice(0, 18)).size).toBe(18);
      for (let i = 1; i < shown.length; i++) expect(shown[i]).not.toBe(shown[i - 1]);
    }
  });

  test('comes in a different order each time', () => {
    const order = (seed: number) => run(new Director(MANY, dice(seed)), 32 * 18).map((e) => e.change.scene).join();
    expect(order(1)).not.toBe(order(2));
  });

  test('rarely shows two of a kind in a row', () => {
    const group = (name: string) => MANY.find((s) => s.name === name)!.group;
    let same = 0;
    let all = 0;
    for (let seed = 1; seed < 20; seed++) {
      const shown = run(new Director(MANY, dice(seed)), 32 * 17).map((e) => group(e.change.scene));
      for (let i = 1; i < shown.length; i++, all++) if (shown[i] === shown[i - 1]) same++;
    }
    expect(same / all).toBeLessThan(0.12);
  });

  test('never answers a drop with a calm scene', () => {
    for (let seed = 1; seed < 30; seed++) {
      const drops = Array.from({ length: 16 }, (_, i) => 12 + i * 12);
      for (const { change } of run(new Director(MANY, dice(seed)), 210, { locked: false, drops })) {
        expect(MANY.find((s) => s.name === change.scene)!.calm).toBe(false);
      }
    }
  });

  test('knows what may come next, so it can be made ready', () => {
    const director = new Director(MANY, dice(5));
    for (let i = 0; i < 40; i++) {
      const ready = director.upcoming;
      expect(ready).not.toContain(director.scene);
      expect(ready.length).toBeLessThanOrEqual(2);
      const [event] = run(director, 60, i % 2 ? { locked: false, drops: [9] } : {});
      expect(ready).toContain(event.change.scene);
    }
  });

  test('steps to the next and the last scene in the order they are listed', () => {
    const director = new Director(MANY);
    expect(director.beside(1)).toBe('s1');
    expect(director.beside(-1)).toBe('s17');
  });
});

describe('scenes that finish their own drop', () => {
  const frame = (beat: number, changes: Partial<MusicState> = {}): MusicState => ({
    ...music(beat), beatCount: beat, beatPhase: 0, beatPulse: 1, kick: 0, snare: 0, ...changes,
  });
  const start = (name = 'swarm') => new Director([
    library.find((s) => s.name === name)!,
    { name: 'silk', group: 'a', calm: true },
    { name: 'range', group: 'b' },
  ], dice(1));

  test.each(['swarm', 'frost', 'cascade'])('%s keeps its scene and palette through the drop, then takes a beat', (name) => {
    const d = start(name);
    const ready = d.upcoming;
    expect(d.update(frame(64, { drop: 1 }), 25)).toBeNull();
    expect(d.update(frame(65), 0.5)).toBeNull();
    expect(d.update(frame(71), 3.4)).toBeNull();
    expect(d.update(frame(71, { beatPhase: 0.8, kick: 1 }), 0.2)).toBeNull();
    expect(d.scene).toBe(name);
    expect(d.upcoming).toEqual(ready);
    expect(d.update(frame(72), 0.1)).toEqual({ scene: 'range', blend: 0.4, palette: 1 });
    expect(d.update(frame(73, { drop: 1 }), 0.5)).toBeNull();
  });

  test('a drop without a grid waits for a fresh drum hit, even across the drift deadline', () => {
    const d = start();
    const free = (kick: number, snare = 0) => frame(0, { locked: false, kick, snare });
    expect(d.update({ ...free(1), drop: 1 }, 44)).toBeNull();
    expect(d.update(free(0.9), 3.95)).toBeNull();
    expect(d.update(free(0.6), 0.1)).toBeNull();
    expect(d.update(free(0.4, 0.8), 0.2)?.scene).toBe('range');
  });

  test('a silent or stalled ending lets the pending change expire', () => {
    const d = start();
    d.update(frame(0, { drop: 1 }), 10);
    expect(d.update(frame(12), 6)).toBeNull();
    expect(d.update(frame(13), 0.5)).toBeNull();
    expect(d.scene).toBe('swarm');
    expect(d.update(frame(32), 10)?.blend).toBe(4);
  });

  test('manual selection interrupts the hold without spending an extra palette', () => {
    const d = start();
    d.update(frame(0, { drop: 1 }), 10);
    d.auto = false;
    d.choose('silk');
    expect(d.update(frame(1), 0.2)).toEqual({ scene: 'silk', blend: 1.2, palette: 1 });
    d.auto = true;
    expect(d.update(frame(8), 4)).toBeNull();
  });

  test('turning Auto off and back on between frames cancels the hold', () => {
    const d = start();
    d.update(frame(0, { drop: 1 }), 10);
    d.auto = false;
    d.auto = true;
    expect(d.update(frame(8), 4.1)).toBeNull();
    expect(d.scene).toBe('swarm');
  });

  test('a new track or a seek discards the old cue', () => {
    const d = start();
    d.update(frame(0, { drop: 1 }), 10);
    d.cancelDrop();
    expect(d.update(frame(8), 4.1)).toBeNull();
    expect(d.scene).toBe('swarm');
  });

  test('other scenes retain their quick change on a drop', () => {
    expect(start('ink').update(frame(64, { drop: 1 }), 25)?.blend).toBe(0.4);
  });
});
