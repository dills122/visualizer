import { describe, expect, it } from 'vitest';
import { Growth, shards } from '../src/scenes/shards';

describe('shards', () => {
  const pieces = shards(9);

  it('cover the whole square once, with no gaps and nothing twice', () => {
    let area = 0;
    for (const p of pieces) {
      const [a, b, c] = p.corners;
      area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
      for (const [x, y] of p.corners) expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThanOrEqual(1);
    }
    expect(area).toBeCloseTo(4, 6);
  });

  it('turn about their own middles, and are not all alike', () => {
    for (const p of pieces) {
      expect(p.middle[0]).toBeCloseTo((p.corners[0][0] + p.corners[1][0] + p.corners[2][0]) / 3, 6);
      expect(p.middle[1]).toBeCloseTo((p.corners[0][1] + p.corners[1][1] + p.corners[2][1]) / 3, 6);
    }
    expect(new Set(pieces.map((p) => p.luck.toFixed(4))).size).toBeGreaterThan(pieces.length * 0.9);
  });
});

describe('Growth', () => {
  const run = (g: Growth, seconds: number, m = { level: 0.5, intensity: 0.5, drop: 0, phrase: 0 }) => {
    let [steps, breaks] = [0, 0];
    for (let i = 0; i < seconds * 60; i++) {
      const now = g.step(1 / 60, m);
      steps += now.steps;
      if (now.broke) breaks++;
    }
    return { steps, breaks };
  };

  it('grows a crystal over several bars, and stops before it reaches the edge of its grid', () => {
    const g = new Growth(600);
    const first = run(g, 6);
    expect(first.steps).toBeGreaterThan(80);
    expect(first.steps).toBeLessThan(600);
    expect(run(g, 28).steps + first.steps).toBeLessThanOrEqual(600);
  });

  it('breaks at a drop, once, and begins another', () => {
    const g = new Growth(600);
    run(g, 5);
    expect(g.step(1 / 60, { level: 1, intensity: 1, drop: 1, phrase: 1 }).broke).toBe(true);
    const after = run(g, 3, { level: 1, intensity: 1, drop: 0.5, phrase: 1 });
    expect(after.breaks).toBe(0);
    expect(after.steps).toBeGreaterThan(50);
  });

  it('gives way to another at the end of a phrase once it is full grown, and otherwise waits', () => {
    const g = new Growth(200);
    run(g, 2);
    expect(run(g, 0.1, { level: 0.5, intensity: 0.5, drop: 0, phrase: 1 }).breaks).toBe(0);
    run(g, 14, { level: 0.5, intensity: 0.5, drop: 0, phrase: 1 });
    expect(run(g, 0.1, { level: 0.5, intensity: 0.5, drop: 0, phrase: 2 }).breaks).toBe(1);
  });

  it.each([0, 0.1, 0.5])('thaws on a timeout at level %s, then regrows without a shatter', (level) => {
    const g = new Growth(200);
    const weather = { level, intensity: 0, drop: 0, phrase: 0 };
    for (let i = 0; i < 15 * 60 && g.grown < 200; i++) g.step(1 / 60, weather);
    expect(run(g, 23, weather).breaks).toBe(0);
    expect(g.grown).toBe(200);
    let thaws = 0;
    for (let i = 0; i < 120; i++) {
      const now = g.step(1 / 60, weather);
      expect(now.broke).toBe(false);
      if (now.thawed) thaws++;
    }
    expect(thaws).toBe(1);
    expect(g.grown).toBeGreaterThan(0);
    expect(g.grown).toBeLessThan(200);
  });

  it('ignores a silent phrase change and still shatters on the next drop', () => {
    const g = new Growth(200);
    run(g, 15);
    expect(run(g, 0.2, { level: 0, intensity: 0, drop: 0, phrase: 1 }).breaks).toBe(0);
    expect(g.step(1 / 60, { level: 0.8, intensity: 1, drop: 1, phrase: 2 }).broke).toBe(true);
  });
});
