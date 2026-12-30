import { expect, test } from 'vitest';
import { rangeGrid } from '../src/scenes/range';

test.each(['high', 'low'] as const)('Range gives every %s quality row its own moment of music', (quality) => {
  const { rows, rowSeconds } = rangeGrid(quality);
  // MusicUniforms keeps four seconds. Even at the end of a slide the back row must still be in range.
  for (const slide of [0, 0.5, 0.999]) {
    const ages = Array.from({ length: rows }, (_, i) => (i + slide) * rowSeconds);
    expect(ages.at(-1)).toBeLessThan(4);
    expect(new Set(ages.map((age) => Math.floor(age * 60))).size).toBe(rows);
  }
});
