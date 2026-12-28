import { describe, expect, test } from 'vitest';
import { View, foldHome, tiling } from '../src/scenes/hyperbolic';

const points: [number, number][] = Array.from({ length: 40 }, (_, i) => {
  const r = 0.93 * Math.sqrt((i + 0.5) / 40);
  return [Math.cos(i * 2.4) * r, Math.sin(i * 2.4) * r];
});

describe('hyperbolic tilings', () => {
  test('have mirrors that meet the rim of the disc squarely', () => {
    for (const sides of [5, 6, 7, 8]) {
      const { far, radius, inner } = tiling(sides);
      expect(far ** 2).toBeCloseTo(1 + radius ** 2);
      expect(inner).toBeCloseTo(far - radius);
      // Four tiles meet at a corner, so mirrors next to each other cross at a right angle.
      const apart = 2 * far * Math.sin(Math.PI / sides);
      expect(apart ** 2).toBeCloseTo(2 * radius ** 2);
    }
  });

  test('bring every point home to the middle tile', () => {
    const t = tiling(6);
    for (const [x, y] of points) {
      const home = foldHome(t, x, y);
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        expect(Math.hypot(home.x - t.far * Math.cos(a), home.y - t.far * Math.sin(a))).toBeGreaterThanOrEqual(t.radius - 1e-9);
      }
    }
  });

  test('look the same on both sides of a mirror, so patterns join up', () => {
    const t = tiling(5);
    const inside = foldHome(t, t.inner - 1e-7, 0);
    const outside = foldHome(t, t.inner + 1e-7, 0);
    expect(outside.x).toBeCloseTo(inside.x, 5);
    expect(outside.kind).not.toEqual(inside.kind);
  });

  test('sliding for ever never leaves the middle, loses precision or changes what is seen', () => {
    const t = tiling(6);
    const view = new View(t);
    for (let i = 0; i < 20000; i++) {
      const before = view.copy();
      view.slide(0.03 * Math.cos(i * 0.01), 0.03 * Math.sin(i * 0.013), 0.002);
      expect(Math.hypot(view.b[0], view.b[1]) / Math.hypot(view.a[0], view.a[1])).toBeLessThan(0.75);
      if (i % 500 > 1) continue;
      expect(view.a[0] ** 2 + view.a[1] ** 2 - view.b[0] ** 2 - view.b[1] ** 2).toBeCloseTo(1, 6);
      // The same small step without coming home afterwards shows the same tiles in the same places.
      before.slide(0.03 * Math.cos(i * 0.01), 0.03 * Math.sin(i * 0.013), 0.002, false);
      for (const [x, y] of points.slice(0, 20)) {
        const one = view.see(x, y);
        const two = before.see(x, y);
        expect(one.kind).toEqual(two.kind);
        expect(one.x).toBeCloseTo(two.x, 4);
        expect(one.y).toBeCloseTo(two.y, 4);
      }
    }
  });
});
