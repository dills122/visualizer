import { describe, expect, test } from 'vitest';
import { AHEAD, BEHIND, GAP, Track, faces, inStep, pace, type Song } from '../src/scenes/track';

const quiet: Song = { lead: 0, height: 0, leap: 0, intensity: 0.5, beat: false, country: 0, daring: 1 };
const sing = (over: Partial<Song> = {}): Song => ({ ...quiet, lead: 1, ...over });
const last = (t: Track) => t.places[t.places.length - 1];
/** Rides on for so many units, with the same thing playing. */
const ride = (t: Track, units: number, song: Song, each = () => {}) => {
  for (let i = 0; i < units / 0.4; i++) { t.ride(0.4, 0.4 / 20, song); each(); }
};
const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i], 0);

describe('the track', () => {
  test('climbs with a tune that rises, and falls with one that sinks', () => {
    const t = new Track();
    ride(t, 60, sing({ height: 0 }));
    const start = last(t).y;
    ride(t, 25, sing({ height: 1 }));
    const top = last(t).y;
    expect(top).toBeGreaterThan(start + 4);
    ride(t, 40, sing({ height: -1 }));
    expect(last(t).y).toBeLessThan(top - 8);
  });

  test('lies level under a note that is held', () => {
    const t = new Track();
    ride(t, 160, sing({ height: 0.4 }));
    expect(Math.abs(last(t).slope)).toBeLessThan(0.05);
  });

  test('makes a loop of a wide leap up and a corkscrew of one down, and comes out upright', () => {
    for (const leap of [1, -1]) {
      const t = new Track();
      ride(t, 120, quiet);
      t.ride(GAP, 0.05, sing({ leap }));
      let lowest = 1;
      ride(t, 90, sing(), () => { lowest = Math.min(lowest, faces(last(t)).up[1]); });
      expect(lowest, `leap ${leap}`).toBeLessThan(-0.95);
      expect(faces(last(t)).up[1], `leap ${leap}`).toBeGreaterThan(0.8);
    }
  });

  test('never stands on its head for those who want less motion', () => {
    const t = new Track();
    ride(t, 600, sing({ leap: 1, daring: 0, height: 0.8 }), () => expect(faces(last(t)).up[1]).toBeGreaterThan(0.75));
  });

  test('is one smooth line, and stays out of the water, whatever is sung', () => {
    const t = new Track();
    for (let i = 0; i < 4000; i++) {
      const height = Math.sin(i * 0.37) * Math.sin(i * 0.011);
      if (i % 900 === 899) t.plunge();
      t.ride(0.5, 0.02, { lead: i % 50 > 10 ? 1 : 0, height, leap: i % 300 === 0 ? 1 : i % 300 === 150 ? -1 : 0, intensity: (i % 700) / 700, beat: i % 20 === 0, country: 0, daring: 1 });
      for (let k = 1; k < 3; k++) {
        const [a, b] = [t.at(k * 9), t.at(k * 9 + 0.1)];
        const [f, g] = [faces(a), faces(b)];
        for (const v of [...f.ahead, ...f.up, ...f.side, a.x, a.y, a.z]) expect(Number.isFinite(v)).toBe(true);
        expect(dot(f.ahead, f.up)).toBeCloseTo(0, 6);
        expect(dot(f.up, f.up)).toBeCloseTo(1, 6);
        expect(dot(f.ahead, g.ahead)).toBeGreaterThan(0.99);
        expect(dot(f.up, g.up)).toBeGreaterThan(0.99);
      }
      expect(t.at(0).y - t.sea).toBeGreaterThan(1);
    }
  });

  test('stays near where the numbers are exact, however long the ride', () => {
    const t = new Track();
    for (let i = 0; i < 30_000; i++) t.ride(0.9, 0.05, sing({ height: Math.sin(i * 0.02) }));
    expect(Math.hypot(t.at(0).x, t.at(0).z)).toBeLessThan(2000);
    expect(t.places.length).toBeLessThan(AHEAD * 1.3);
  });

  test('falls away under the rider at a drop, without a jolt', () => {
    const t = new Track();
    ride(t, 100, { ...quiet, intensity: 0.2 });
    const before = t.at(0);
    t.plunge();
    const after = t.at(0);
    expect(Math.hypot(before.x - after.x, before.y - after.y, before.z - after.z)).toBeLessThan(1e-6);
    let lowest = before.y;
    ride(t, 60, { ...quiet, intensity: 1 }, () => { lowest = Math.min(lowest, t.at(0).y); });
    expect(lowest).toBeLessThan(before.y - 18);
  });

  test('carries a gate for each beat', () => {
    const t = new Track();
    ride(t, 200, quiet);
    for (let i = 0; i < 100; i++) t.ride(1.2, 0.05, { ...quiet, beat: i % 10 === 0 });
    const gates = t.places.slice(BEHIND).flatMap((p, i) => (p.gate ? [i * GAP] : []));
    expect(gates.length).toBeGreaterThanOrEqual(8);
    for (let i = 1; i < gates.length; i++) expect(gates[i] - gates[i - 1]).toBeCloseTo(12, -0.5);
  });
});

describe('the ride', () => {
  test('is slow over a crest and fast in a dip', () => {
    const run = (slope: number, from: number) => { let v = from; for (let i = 0; i < 40; i++) v = pace(v, slope, 20, 1 / 60); return v; };
    expect(run(0.6, 20)).toBeLessThan(17);
    expect(run(-0.6, 20)).toBeGreaterThan(23);
  });

  test('neither stops nor runs away', () => {
    let up = 20;
    let down = 20;
    for (let i = 0; i < 2000; i++) { up = pace(up, 1.4, 14, 1 / 30); down = pace(down, -1.4, 34, 1 / 30); }
    expect(up).toBeGreaterThan(5);
    expect(down).toBeLessThan(70);
  });

  test('comes to each gate on a beat', () => {
    const [bpm, speed] = [120, 22];
    let [toGate, beat] = [7, 0.3];
    const misses: number[] = [];
    for (let i = 0; i < 1200; i++) {
      const dt = 1 / 60;
      toGate -= speed * inStep(toGate, speed, beat, bpm) * dt;
      beat = (beat + (dt * bpm) / 60) % 1;
      if (toGate <= 0) { toGate += 11; misses.push(Math.min(beat, 1 - beat)); }
    }
    expect(misses.slice(-10).every((m) => m < 0.12)).toBe(true);
  });
});
