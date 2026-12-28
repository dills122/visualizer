import { describe, expect, test } from 'vitest';
import { LINE, LINE_HALF, LINE_HEIGHT, PLANS, ROOT, TRUNK, TRUNK_HEIGHT, moved, type Copy } from '../src/scenes/plants';

/** Where a copy puts a point of the whole. The scene's shader does the reverse. */
const place = (c: Copy, [x, y]: number[]) => [
  c.x + c.size * (Math.cos(c.turn) * x + Math.sin(c.turn) * y),
  c.y + c.size * (Math.cos(c.turn) * y - Math.sin(c.turn) * x),
];

/** Every point that copies of copies reach, starting from the ends of what the sound draws. */
function grown(copies: Copy[], from: number[][]): number[][] {
  let all = from;
  let newest = from;
  for (let depth = 0; depth < 6; depth++) {
    newest = newest.flatMap((p) => copies.map((c) => place(c, p))).slice(0, 20000);
    all = all.concat(newest);
  }
  return all;
}

describe('the patterns that Fern grows', () => {
  test('branches grow out of the trunk', () => {
    for (const [i, plan] of PLANS.entries()) {
      if (plan.seed !== TRUNK) continue;
      for (const copy of plan.copies) {
        const [x, y] = place(copy, [0, ROOT]);
        expect(Math.abs(x), `pattern ${i}`).toBeLessThan(0.01);
        expect(y, `pattern ${i}`).toBeGreaterThan(ROOT);
        expect(y, `pattern ${i}`).toBeLessThan(ROOT + TRUNK_HEIGHT + 0.01);
      }
    }
  });

  test('branches stay on the trunk, and the dragon on its line, while the music sways them', () => {
    for (const [i, plan] of PLANS.entries()) {
      if (plan.seed !== TRUNK && plan.copies.length !== 2) continue;
      const end = plan.seed === TRUNK ? [0, ROOT] : [-LINE_HALF, LINE_HEIGHT];
      for (const copy of plan.copies) {
        const [x, y] = place(copy, end);
        const swayed = moved(copy, 0.3, 1.05);
        expect(swayed.turn, `pattern ${i}`).toBeCloseTo(copy.turn + 0.3);
        expect(swayed.size, `pattern ${i}`).toBeCloseTo(copy.size * 1.05);
        expect(place(swayed, end)[0], `pattern ${i}`).toBeCloseTo(x, 2);
        expect(place(swayed, end)[1], `pattern ${i}`).toBeCloseTo(y, 2);
      }
    }
  });

  test('the halves of the dragon reach from the ends of the line to one point above it', () => {
    const [left, right] = PLANS.find((p) => p.seed === LINE && p.copies.length === 2)!.copies;
    const [from, to] = [[-LINE_HALF, LINE_HEIGHT], [LINE_HALF, LINE_HEIGHT]];
    const apart = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    expect(apart(place(left, from), from)).toBeLessThan(0.02);
    expect(apart(place(right, from), to)).toBeLessThan(0.02);
    expect(apart(place(left, to), place(right, to))).toBeLessThan(0.02);
    expect(place(left, to)[1]).toBeGreaterThan(LINE_HEIGHT + 0.2);
  });

  test('the copies cover no more than the whole, or they run together into a blob', () => {
    for (const [i, plan] of PLANS.entries()) {
      const area = plan.copies.filter((c) => c.size < 0.8).reduce((sum, c) => sum + c.size ** 2, 0);
      expect(area, `pattern ${i}`).toBeLessThan(1.01);
    }
  });

  test('each fills a good part of the height, and little of it is cut off', () => {
    for (const [i, plan] of PLANS.entries()) {
      const heights = grown(plan.copies, plan.seed === TRUNK ? [[0, ROOT], [0, ROOT + TRUNK_HEIGHT]] : [[0, 0.115], [0, -0.115]]).map(([, y]) => y).sort((a, b) => a - b);
      const at = (part: number) => heights[Math.floor(part * (heights.length - 1))];
      expect(at(1) - at(0), `pattern ${i}`).toBeGreaterThan(0.5);
      expect(at(0.95), `pattern ${i}`).toBeLessThan(0.5);
      expect(at(0.05), `pattern ${i}`).toBeGreaterThan(-0.5);
    }
  });
});
