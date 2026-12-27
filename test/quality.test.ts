import { describe, expect, test } from 'vitest';
import { QualityGovernor } from '../src/render/quality';

const run = (g: QualityGovernor, ms: number, seconds: number) => {
  const scales: number[] = [];
  for (let t = 0; t < seconds * 1000; t += ms) scales.push(g.frame(ms));
  return scales;
};
const changes = (scales: number[]) => scales.filter((s, i) => i > 0 && s !== scales[i - 1]).length;

describe('quality governor', () => {
  test('starts at full quality and stays there while frames are quick', () => {
    expect(new Set(run(new QualityGovernor({ min: 0.5, max: 1 }), 16.7, 20))).toEqual(new Set([1]));
  });

  test('lowers resolution within two seconds of slow frames, but not at once', () => {
    const scales = run(new QualityGovernor({ min: 0.5, max: 1 }), 30, 2);
    expect(scales[10]).toBe(1);
    expect(scales.at(-1)).toBeLessThan(0.9);
  });

  test('never leaves its limits', () => {
    expect(run(new QualityGovernor({ min: 0.5, max: 1 }), 100, 60).at(-1)).toBe(0.5);
  });

  test('recovers gradually, at most once every five seconds', () => {
    const g = new QualityGovernor({ min: 0.5, max: 1 });
    run(g, 40, 6);
    const recovery = run(g, 8, 30);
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
    expect(run(new QualityGovernor({ min: 0.5, max: 1 }), 400, 6).at(-1)).toBe(0.5);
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
});
