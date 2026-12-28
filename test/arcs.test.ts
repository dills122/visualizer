import { describe, expect, it } from 'vitest';
import { Arcs } from '../src/scenes/arcs';

const calm = { kick: 0, drop: 0, level: 0.3 };
const run = (a: Arcs, seconds: number, m = calm) => { for (let i = 0; i < seconds * 60; i++) a.step(1 / 60, m); };
const apart = (a: Arcs, i: number, j: number) => Math.acos(Math.min(1, Math.max(-1, a.ends[i].reduce((s, v, k) => s + v * a.ends[j][k], 0))));

describe('Arcs', () => {
  it('ends every filament on the glass, however long and hard it runs', () => {
    const a = new Arcs(12);
    for (let i = 0; i < 60 * 90; i++) a.step(i % 5 ? 1 / 60 : 1 / 20, { kick: i % 20 ? 0 : 1, drop: i % 700 < 60 ? 1 : 0, level: 1 });
    for (const e of [...a.ends, ...a.trails]) {
      const r = Math.hypot(...e);
      expect(r).toBeGreaterThan(0.5);
      expect(r).toBeLessThan(1.01);
    }
    for (const e of a.ends) expect(Math.hypot(...e)).toBeCloseTo(1, 5);
  });

  it('keeps filaments out of each other\'s way, since they carry the same charge', () => {
    const a = new Arcs(10);
    run(a, 20);
    let nearest = Infinity;
    for (let i = 0; i < 10; i++) for (let j = 0; j < i; j++) nearest = Math.min(nearest, apart(a, i, j));
    expect(nearest).toBeGreaterThan(0.25);
  });

  it('draws them toward the place a kick touches, and lets them go again', () => {
    const a = new Arcs(12);
    run(a, 10);
    const near = () => a.ends.filter((e) => e.reduce((s, v, k) => s + v * a.touch[k], 0) > 0.75).length;
    a.step(1 / 60, { ...calm, kick: 1 });
    const before = near();
    run(a, 0.35);
    expect(near()).toBeGreaterThan(before + 1);
    const during = near();
    run(a, 6);
    expect(near()).toBeLessThan(during);
  });

  it('touches the glass somewhere on the near side, and somewhere else each time', () => {
    const a = new Arcs(8);
    const places = new Set<string>();
    for (let i = 0; i < 6; i++) {
      a.step(1 / 60, { ...calm, kick: 1 });
      expect(a.touch[2]).toBeGreaterThan(0);
      places.add(a.touch.map((v) => v.toFixed(2)).join());
      run(a, 0.6);
    }
    expect(places.size).toBe(6);
  });
});
