import { describe, expect, test } from 'vitest';
import { LAP, hillsAhead } from '../src/scenes/hills';

describe('the hills of the meadow', () => {
  test('come closer without a jump as one is passed', () => {
    const before = hillsAhead(7 - 1e-7, 6);
    const after = hillsAhead(7, 6);
    for (let j = 0; j < 5; j++) {
      expect(after[j].id).toBe(before[j + 1].id);
      expect(after[j].size).toBeCloseTo(before[j + 1].size, 4);
      expect(after[j].x).toBeCloseTo(before[j + 1].x, 4);
    }
  });

  test('join up at the end of a lap', () => {
    const last = hillsAhead(LAP - 1e-7, 6);
    const first = hillsAhead(0, 6);
    for (let j = 0; j < 5; j++) {
      expect(first[j].id).toBe(last[j + 1].id);
      expect(first[j].x).toBeCloseTo(last[j + 1].x, 4);
    }
  });

  test('are joined by one road', () => {
    const hills = hillsAhead(12.3, 6);
    for (let j = 1; j < 6; j++) {
      // Where the road ends on one hill is where it starts on the next, measured on the screen.
      const ends = -(hills[j].x - hills[j].lean) * hills[j].size;
      expect(ends).toBeCloseTo(-hills[j - 1].x * hills[j - 1].size, 6);
    }
  });
});
