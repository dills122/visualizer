import { describe, expect, test } from 'vitest';
import { Bath, OPS, comb, drop, place, swirl, trace, wave, type Op } from '../src/scenes/marbling';

const inside = (op: Op, x: number, y: number) => trace([op], x, y).hit === 0;

describe('marbling', () => {
  test('a drop colours its own circle and pushes the rest outward without losing any', () => {
    const d = drop(0.1, 0, 0.2, 0);
    expect(inside(d, 0.1, 0.19)).toBe(true);
    expect(inside(d, 0.1, 0.21)).toBe(false);
    // What is now 0.25 from the middle came from closer in, and the ring it lies on still has its area.
    const { y } = trace([d], 0.1, 0.25);
    expect(y ** 2).toBeCloseTo(0.25 ** 2 - 0.2 ** 2);
  });

  test('a new drop lies on top of the old ones', () => {
    const ops = [drop(0, 0, 0.2, 0), drop(0, 0, 0.3, 0)]; // newest first
    expect(trace(ops, 0, 0.1).hit).toBe(0);
    expect(trace(ops, 0, 0.3).hit).toBe(1);
    expect(trace(ops, 0, 0.5).hit).toBe(-1);
  });

  test('combs, waves and swirls move colour about and keep every area', () => {
    const e = 1e-4;
    for (const op of [comb(0.6, 0.2, 0.15, 0.03), wave(1.1, 0.05, 0.11, 0.4), swirl(0.1, -0.1, 2, 0.3)]) {
      for (const [x, y] of [[0.31, 0.12], [-0.4, 0.27], [0.05, -0.33]]) {
        const at = trace([op], x, y);
        const right = trace([op], x + e, y);
        const up = trace([op], x, y + e);
        const area = ((right.x - at.x) * (up.y - at.y) - (right.y - at.y) * (up.x - at.x)) / e ** 2;
        expect(area).toBeCloseTo(1, 2);
        expect(Math.hypot(at.x - x, at.y - y)).toBeGreaterThan(1e-4);
      }
    }
  });

  test('the bath is covered from the start, and stays covered for hours', () => {
    const bath = new Bath(16 / 9, 3);
    const bare = () => {
      let n = 0;
      for (let i = 0; i <= 20; i++) for (let j = 0; j <= 12; j++) {
        if (trace(bath.ops, (i / 20 - 0.5) * (16 / 9), j / 12 - 0.5).hit < 0) n++;
      }
      return n;
    };
    expect(bare()).toBe(0);
    for (let i = 0; i < 1500; i++) {
      const a = i * 2.4;
      bath.add(i % 4 === 3 ? comb(a, i * 0.1, 0.2, 0.05) : drop(...place(i, 16 / 9, 0.95), 0.09 + 0.08 * ((i * 0.618) % 1), i));
      expect(bath.ops.length).toBeLessThanOrEqual(OPS);
      if (i % 50 === 0) expect(bare(), `after ${i}`).toBe(0);
    }
  });
});
