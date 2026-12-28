import { describe, expect, test } from 'vitest';
import { fieldLines, type Pole } from '../src/scenes/field';

const POINTS = 80;
function lines(poles: Pole[], count: number) {
  const out = new Float32Array(count * POINTS * 4);
  fieldLines(poles, count, POINTS, 6, out);
  return Array.from({ length: count }, (_, l) => Array.from({ length: POINTS }, (_, i) => [...out.subarray((l * POINTS + i) * 4, (l * POINTS + i) * 4 + 4)]));
}

describe('field lines', () => {
  test('run from one magnet to its opposite', () => {
    const all = lines([[-1, 0, 0, 1], [1, 0, 0, -1]], 40);
    const arrived = all.filter((line) => Math.hypot(line.at(-1)![0] - 1, line.at(-1)![1], line.at(-1)![2]) < 0.15);
    expect(arrived.length).toBeGreaterThan(20);
    for (const [x, y, z] of all.map((line) => line[0])) expect(Math.hypot(x + 1, y, z)).toBeCloseTo(0.08, 2);
  });

  test('of a single magnet leave straight and fade before the edge', () => {
    for (const line of lines([[0, 0, 0, 1]], 12)) {
      const [a, b] = [line[1], line.at(-1)!];
      const cos = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(a[0], a[1], a[2]) * Math.hypot(b[0], b[1], b[2]));
      expect(cos).toBeGreaterThan(0.999);
      expect(b[3]).toBeLessThan(0.1);
      for (let i = 1; i < POINTS; i++) expect(line[i][3]).toBeLessThanOrEqual(line[i - 1][3]);
    }
  });

  test('stay finite when magnets meet or there are none', () => {
    for (const poles of [[], [[0, 0, 0, 1], [0, 0, 0, -1]], [[0, 0, 0, -1]]] as Pole[][]) {
      for (const v of lines(poles, 6).flat(2)) expect(Number.isFinite(v)).toBe(true);
    }
  });
});
