import { describe, expect, it } from 'vitest';
import { Tide } from '../src/render/tide';

describe('Tide', () => {
  it('moves by as much as it is told, either way, and never jumps', () => {
    const tide = new Tide(10);
    let last = 0;
    for (let i = 0; i < 1000; i++) {
      const now = tide.move(0.07);
      expect(Math.abs(now - last)).toBeLessThanOrEqual(0.07 + 1e-9);
      last = now;
    }
  });

  it('stays between zero and its limit for as long as it runs, even over a long gap', () => {
    const tide = new Tide(10);
    let highest = 0;
    for (const step of [3, 6, 0.5, 4, 25, 1000.3, 0.1, 9]) {
      const now = tide.move(step);
      expect(now).toBeGreaterThanOrEqual(0);
      expect(now).toBeLessThanOrEqual(10);
      highest = Math.max(highest, now);
    }
    expect(highest).toBeGreaterThan(9);
  });
});
