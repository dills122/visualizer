import { describe, expect, test } from 'vitest';
import { FORMS, waves } from '../src/scenes/forms';

describe('form constants', () => {
  test('close up after one turn, so that no seam shows', () => {
    for (const n of [5, 6, 8]) for (const [, around] of waves(n)) expect(Number.isInteger(around)).toBe(true);
  });

  test('build the honeycomb from three waves of one length, a third of a turn apart', () => {
    const [, rings, left, right] = waves(6);
    const long = (w: number[]) => Math.hypot(w[0], w[1]);
    expect(long(left)).toBeCloseTo(long(rings));
    expect(long(right)).toBeCloseTo(long(rings));
    // Together they cancel out, as waves a third of a turn apart do.
    expect(left[0] + right[0]).toBeCloseTo(rings[0]);
    expect(left[1] + right[1]).toBeCloseTo(0);
  });

  test('include the four that Klüver found, and each has something to it', () => {
    for (const name of ['tunnel', 'spiral', 'honeycomb', 'cobweb']) expect(FORMS.some((f) => f.name === name), name).toBe(true);
    for (const f of FORMS) expect(Math.max(...f.mix)).toBe(1);
  });
});
