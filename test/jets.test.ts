import { describe, expect, test } from 'vitest';
import { COLUMNS, Eruption, GRAVITY, PATTERNS, Pressure, Programme, RINGS, flightOf, speedTo, tuneTop } from '../src/scenes/jets';

const quiet = () => new Float32Array(64);
const music = (over: object = {}) => ({ dt: 1 / 60, spectrum: quiet(), kick: 0, intensity: 0.6, drop: 0, phrase: 0, flow: 0, ...over });
const band = (ring: number, loud: number) => quiet().map((_, i) => (i >= RINGS[ring].from && i < RINGS[ring].to ? loud : 0));
const heights = (p: Pressure) => [...p.speeds].map((v) => (v * v) / (2 * GRAVITY));

describe('water', () => {
  test('thrown to a height gets there and no higher', () => {
    const v = speedTo(3);
    const t = v / GRAVITY;
    expect(v * t - (GRAVITY * t * t) / 2).toBeCloseTo(3);
    expect(flightOf(v)).toBeCloseTo(2 * t);
  });

  test('is never in the air for longer than is remembered', () => {
    for (const { top } of RINGS) expect(flightOf(speedTo(top * 1.7))).toBeLessThan(4.1);
  });
});

describe('the crown of jets', () => {
  test('holds its pressure and angle from launch through landing and resets on the next drop', () => {
    const crown = new Eruption();
    const launch = { dt: 1 / 60, bass: 1, kick: 1, drop: 1 };
    crown.step(launch, 0.7);
    expect(crown.age).toBe(0);
    expect(crown.power).toBe(1);
    const quiet = { ...launch, bass: 0, kick: 0, drop: 0 };
    for (let i = 0; i < 150; i++) crown.step(quiet, 1);
    expect(crown.age).toBeCloseTo(2.5);
    expect(crown.angle).toBe(0.7);
    expect(crown.power).toBe(1);
    crown.step({ ...quiet, drop: 1 }, 1.2);
    expect(crown.age).toBe(0);
    expect(crown.angle).toBe(1.2);
    expect(crown.power).toBeLessThan(1);
  });

  test('frames the peak, then settles even if the drop envelope stays high', () => {
    const crown = new Eruption();
    const hit = { dt: 1 / 30, bass: 1, kick: 1, drop: 1 };
    for (let i = 0; i < 46; i++) crown.step(hit, 0);
    expect(crown.lift).toBeGreaterThan(0.95);
    for (let i = 0; i < 210; i++) crown.step(hit, 0);
    expect(crown.lift).toBeLessThan(0.01);
    expect(crown.age).toBeCloseTo(8.5);
  });
});

describe('the pressure in the pipes', () => {
  test('the highest pitches give only the rim a small lift', () => {
    const idle = new Pressure();
    idle.step(music());
    for (let bin = 0; bin < 64; bin++) {
      const p = new Pressure();
      const spectrum = quiet();
      spectrum[bin] = 1;
      p.step(music({ spectrum }));
      const lifted = [...p.speeds].map((v, i) => v > idle.speeds[i]);
      expect(lifted.filter(Boolean)).toHaveLength(1);
      if (bin >= 52) expect(lifted.at(-1)).toBe(true);
    }
    const p = new Pressure();
    const spectrum = quiet().fill(1, 52);
    for (let i = 0; i < 60; i++) p.step(music({ spectrum }));
    expect(heights(p).at(-1)).toBeLessThan(RINGS.at(-1)!.top * 0.4);
  });

  test('follows each ring\'s own part of the sound', () => {
    const p = new Pressure();
    for (let i = 0; i < 20; i++) p.step(music({ spectrum: band(3, 0.7) }));
    const h = heights(p);
    h.forEach((height, ring) => { if (ring !== 3) expect(height).toBeLessThan(h[3] / 3); });
  });

  test('answers within a twentieth of a second and lets go more slowly', () => {
    const p = new Pressure();
    for (let i = 0; i < 60; i++) p.step(music());
    const before = heights(p)[2];
    for (let i = 0; i < 3; i++) p.step(music({ spectrum: band(2, 0.8) }));
    const after = heights(p)[2];
    expect(after).toBeGreaterThan(before + RINGS[2].top * 0.4);
    for (let i = 0; i < 3; i++) p.step(music());
    expect(heights(p)[2]).toBeGreaterThan(after * 0.4);
  });

  test('gets used to what stays loud, so that a quiet song dances as high as a loud one', () => {
    const reach = (loud: number) => {
      const p = new Pressure();
      let most = 0;
      for (let i = 0; i < 1200; i++) {
        p.step(music({ spectrum: band(1, i % 30 < 8 ? loud : loud * 0.3) }));
        if (i > 900) most = Math.max(most, heights(p)[1]);
      }
      return most;
    };
    expect(reach(0.3) / reach(0.9)).toBeGreaterThan(0.75);
  });

  test('never quite goes in silence, and never bursts', () => {
    const p = new Pressure();
    for (let i = 0; i < 600; i++) p.step(music());
    for (const h of heights(p)) expect(h).toBeGreaterThan(0.02);
    for (let i = 0; i < 60; i++) p.step(music({ spectrum: quiet().fill(1), kick: 1, intensity: 1, drop: 1 }));
    heights(p).forEach((h, ring) => expect(h).toBeLessThanOrEqual(RINGS[ring].top * 1.7 + 1e-3));
  });

  test('goes mostly to the innermost ring at a drop: a geyser', () => {
    const p = new Pressure();
    for (let i = 0; i < 6; i++) p.step(music({ drop: 1 }));
    expect(heights(p)[0]).toBeGreaterThan(RINGS[0].top * 1.4);
  });
});

describe('the programme', () => {
  test('changes the pattern with the phrase, and never to the same one', () => {
    const show = new Programme();
    const seen = new Set<string>();
    let last = '';
    for (let phrase = 0; phrase < PATTERNS.length * 2; phrase++) {
      show.step(music({ phrase }));
      expect(show.pattern.name).not.toBe(last);
      last = show.pattern.name;
      seen.add(last);
    }
    expect(seen.size).toBe(PATTERNS.length);
  });

  test('takes up any phrase number, even one from before the song', () => {
    const show = new Programme();
    for (const phrase of [-10, -3, 0, 7, 100001]) {
      show.step(music({ phrase }));
      expect(show.pattern).toBeDefined();
    }
  });

  test('turns by angles that stay small however long it plays', () => {
    const show = new Programme();
    for (let i = 0; i < 5000; i++) show.step(music({ dt: 1 / 20, phrase: Math.floor(i / 300) }));
    expect(Math.abs(show.turned)).toBeLessThanOrEqual(Math.PI * 2);
  });

  test('fits, with the pressures, into what is remembered of every moment', () => {
    expect(COLUMNS).toBeGreaterThanOrEqual(RINGS.length + 3);
  });
});

test('the singer\'s jet stands higher the higher the note, over the range that voices use', () => {
  const tops = [0.2, 0.35, 0.47, 0.6, 0.75].map(tuneTop);
  tops.slice(1).forEach((h, i) => expect(h).toBeGreaterThan(tops[i] + 0.2));
  expect(flightOf(speedTo(tuneTop(1)))).toBeLessThan(4.1);
});
