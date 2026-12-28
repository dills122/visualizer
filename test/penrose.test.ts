import { describe, expect, test } from 'vitest';
import { AXES, EVEN, blocksIn, type Block } from '../src/scenes/penrose';

const around = { left: -6, right: 6, near: -6, far: 6 };
/** Whether a point lies on a block, whose sides are two of the axes. */
function on([x, y]: [number, number], b: Block): boolean {
  const [[ax, ay], [bx, by]] = [AXES[b.r], AXES[b.s]];
  const det = ax * by - ay * bx;
  const [dx, dy] = [x - b.x, y - b.y];
  const p = (dx * by - dy * bx) / det;
  const q = (ax * dy - ay * dx) / det;
  return p > 0 && p < 1 && q > 0 && q < 1;
}
const spots: [number, number][] = Array.from({ length: 150 }, (_, i) => [((i * 0.7548777) % 1) * 9 - 4.5, ((i * 0.5698403) % 1) * 9 - 4.5]);

describe('Penrose blocks', () => {
  test('cover the floor once, with no gap and no overlap', () => {
    for (const shift of [EVEN, [0.3, -0.21, 0.55, 0.02, -0.66]]) {
      const blocks = blocksIn(shift, around);
      for (const p of spots) expect(blocks.filter((b) => on(p, b)).length, `at ${p}`).toBe(1);
    }
  });

  test('come in two shapes, the wide one about 1.618 times as often', () => {
    const blocks = blocksIn(EVEN, { left: -25, right: 25, near: -25, far: 25 });
    const wide = blocks.filter((b) => [1, 4].includes(b.s - b.r)).length;
    expect(wide / (blocks.length - wide)).toBeCloseTo(1.618, 1);
  });

  test('when the pattern shifts, keep their names and step along one axis at a time', () => {
    const before = new Map(blocksIn(EVEN, around).map((b) => [b.name, b]));
    const after = blocksIn(EVEN.map((v, i) => v + [0.02, -0.02, 0, 0, 0][i]), around);
    let moved = 0;
    for (const b of after) {
      const old = before.get(b.name);
      if (!old) continue;
      const far = Math.hypot(b.x - old.x, b.y - old.y);
      if (far > 1e-9) moved++;
      if (far > 1e-9) expect(far).toBeCloseTo(1, 6);
    }
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThan(after.length / 3);
  });

  test('are found just as well after hours of sliding', () => {
    const far = 40000;
    const blocks = blocksIn(EVEN, { left: -6, right: 6, near: far - 6, far: far + 6 });
    for (const [x, y] of spots) expect(blocks.filter((b) => on([x, y + far], b)).length).toBe(1);
  });
});
