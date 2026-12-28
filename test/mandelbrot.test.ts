import { describe, expect, test } from 'vitest';
import { PLACES, diveTo, orbit, type Complex } from '../src/scenes/mandelbrot';

function escapes([x, y]: Complex, steps: number): boolean {
  let [a, b] = [0, 0];
  for (let i = 0; i < steps; i++) {
    [a, b] = [a * a - b * b + x, 2 * a * b + y];
    if (a * a + b * b > 1e4) return true;
  }
  return false;
}

describe('dives into the Mandelbrot set', () => {
  test.each(PLACES.map((p, i) => [i, p] as const))('place %i ends at a copy of the whole set', (_i, place) => {
    const { target, size, turn, closer, period } = diveTo(place);
    expect(size).toBeGreaterThan(1e-12);
    expect(size).toBeLessThan(1e-9);
    // A point of the whole set, looked up in the copy.
    const inCopy = ([a, b]: Complex): Complex => [
      place.x + size * (Math.cos(turn) * a - Math.sin(turn) * b), place.y + size * (Math.sin(turn) * a + Math.cos(turn) * b),
    ];
    for (const inside of [[0, 0], [-0.4, 0.2], [0.15, -0.2], [-1, 0.05], [-1, -0.1]] as Complex[]) expect(escapes(inCopy(inside), period * 60)).toBe(false);
    for (const outside of [[0.7, 0.3], [-0.6, 0.95], [-0.5, -1], [0.4, 0.8]] as Complex[]) expect(escapes(inCopy(outside), period * 60)).toBe(true);
    // One round of an orbit in the copy is one step of the same orbit in the whole set.
    const [cx, cy] = inCopy([-0.4, 0.2]);
    let [a, b] = [0, 0];
    for (let i = 0; i < period; i++) [a, b] = [a * a - b * b + cx, 2 * a * b + cy];
    expect(Math.hypot(a, b) * closer).toBeCloseTo(Math.hypot(-0.4, 0.2), 3);
    // The target has the same place in both.
    const [x, y] = inCopy(target);
    expect(Math.hypot(x - target[0], y - target[1])).toBeLessThan(size * 1e-3);
  });

  test('an orbit begins at zero, follows the rule, and stops once it has left', () => {
    const out = new Float32Array(200);
    expect(orbit([-1, 0], out)).toBe(100);
    expect([...out.subarray(0, 8)]).toEqual([0, 0, -1, 0, 0, 0, -1, 0]);
    const n = orbit([1, 0], out);
    expect(n).toBeLessThan(10);
    expect(Math.hypot(out[(n - 1) * 2], out[(n - 1) * 2 + 1])).toBeGreaterThan(1000);
  });
});
