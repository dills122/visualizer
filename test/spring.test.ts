import { describe, expect, test } from 'vitest';
import { Spring } from '../src/scenes/spring';

describe('a damped spring', () => {
  test('gets to where it is pulled, and never swings past', () => {
    const s = new Spring(9);
    for (let i = 0; i < 120; i++) {
      s.pull(1, 1 / 60);
      expect(s.at).toBeLessThanOrEqual(1 + 1e-6);
    }
    expect(s.at).toBeCloseTo(1, 2);
  });

  test('sets off gently, without a corner', () => {
    const s = new Spring(9);
    s.pull(1, 1 / 60);
    const first = s.at;
    s.pull(1, 1 / 60);
    expect(s.at - first).toBeGreaterThan(first);
  });

  test('takes the same way at any frame rate, and holds still at none', () => {
    const [fast, slow] = [new Spring(7), new Spring(7)];
    for (let i = 0; i < 60; i++) fast.pull(1, 1 / 120);
    for (let i = 0; i < 10; i++) slow.pull(1, 1 / 20);
    expect(slow.at).toBeCloseTo(fast.at, 5);
    slow.pull(1, 0);
    expect(slow.at).toBeCloseTo(fast.at, 5);
  });
});
