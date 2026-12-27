import { describe, expect, test } from 'vitest';
import { QualityGovernor } from '../src/render/quality';

/** Frame times for a machine: a number is a display that never varies, a function depends on resolution. */
type Machine = number | ((scale: number) => number);
const run = (g: QualityGovernor, machine: Machine, seconds: number, from = 1) => {
  const scales: number[] = [];
  let scale = from;
  for (let t = 0; t < seconds * 1000; ) {
    const ms = typeof machine === 'number' ? machine : machine(scale);
    scale = g.frame(ms);
    scales.push(scale);
    t += ms;
  }
  return scales;
};
/** A graphics card that needs `ms` for a full-size frame, on a 60 Hz display. */
const card = (ms: number) => (scale: number) => Math.max(16.7, ms * scale ** 2);
const changes = (scales: number[]) => scales.filter((s, i) => i > 0 && s !== scales[i - 1]).length;

describe('quality governor', () => {
  test('starts at full quality and stays there while frames are quick', () => {
    expect(new Set(run(new QualityGovernor({ min: 0.5, max: 1 }), 16.7, 20))).toEqual(new Set([1]));
  });

  test('lowers resolution within two seconds of slow frames, but not at once', () => {
    const scales = run(new QualityGovernor({ min: 0.5, max: 1 }), card(30), 2);
    expect(scales[10]).toBe(1);
    expect(scales.at(-1)).toBeLessThan(0.9);
  });

  test('never leaves its limits', () => {
    expect(run(new QualityGovernor({ min: 0.5, max: 1 }), card(100), 60).at(-1)).toBe(0.5);
  });

  test('recovers gradually, at most once every five seconds', () => {
    const g = new QualityGovernor({ min: 0.5, max: 1 });
    const low = run(g, card(40), 6).at(-1)!;
    const recovery = run(g, 8, 30, low);
    expect(recovery.at(-1)).toBeGreaterThan(recovery[0]);
    expect(changes(recovery)).toBeLessThanOrEqual(6);
  });

  test('does not keep trying a resolution that was too slow', () => {
    const g = new QualityGovernor({ min: 0.5, max: 1 });
    // A machine that manages 60 fps only below 0.8 scale.
    let scale = 1;
    const seen: number[] = [];
    for (let t = 0; t < 120_000; ) {
      const ms = scale > 0.8 ? 26 : 16.7;
      scale = g.frame(ms);
      seen.push(scale);
      t += ms;
    }
    const lateChanges = changes(seen.slice(Math.floor(seen.length / 2)));
    expect(lateChanges).toBeLessThanOrEqual(6);
  });

  test('helps a machine so slow that every frame looks like a pause', () => {
    expect(run(new QualityGovernor({ min: 0.5, max: 1 }), card(400), 8).at(-1)).toBe(0.5);
  });

  test('ignores long pauses that come one at a time', () => {
    const g = new QualityGovernor({ min: 0.5, max: 1 });
    for (let i = 0; i < 5; i++) {
      run(g, 16.7, 2);
      g.frame(900);
    }
    expect(run(g, 16.7, 2).at(-1)).toBe(1);
  });

  test('ignores a single long pause', () => {
    const g = new QualityGovernor({ min: 0.5, max: 1 });
    run(g, 16.7, 3);
    g.frame(2000);
    expect(run(g, 16.7, 3).at(-1)).toBe(1);
  });

  test.each([
    ['30 fps, as laptops do on battery', 33.3], ['48 Hz', 20.83], ['50 Hz', 20.02], ['24 fps', 41.7],
  ])('a display held to %s keeps full resolution', (_, ms) => {
    const scales = run(new QualityGovernor({ min: 0.45, max: 1 }), ms, 60);
    expect(scales.at(-1)).toBe(1);
    expect(changes(scales)).toBeLessThanOrEqual(4); // tries once, sees it does not help, and stops
  });

  test('still helps when a slow card is behind a capped display', () => {
    const scales = run(new QualityGovernor({ min: 0.45, max: 1 }), (s) => Math.max(33.3, 70 * s ** 2), 40);
    expect(scales.at(-1)).toBeLessThan(0.8);
    expect(scales.at(-1)).toBeGreaterThan(0.5);
  });

  test('notices when the display speeds up again', () => {
    const g = new QualityGovernor({ min: 0.45, max: 1 });
    run(g, 33.3, 20);
    expect(run(g, card(28), 10).at(-1)).toBeLessThan(0.9);
  });
});
