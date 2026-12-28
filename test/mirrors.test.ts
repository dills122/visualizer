import { describe, expect, test } from 'vitest';
import { MIRRORS, Spring, starCorner, starStep } from '../src/scenes/mirrors';

describe('a ball on a spring', () => {
  const settle = (spring: Spring, pull: number, seconds: number, dt = 1 / 60) => {
    for (let t = 0; t < seconds; t += dt) spring.move(pull, dt);
  };

  test('is pulled out by the bass and comes back to rest', () => {
    const spring = new Spring(6, 0.3);
    settle(spring, 1, 0.3);
    expect(spring.at).toBeGreaterThan(0.4);
    settle(spring, 0, 6);
    expect(Math.abs(spring.at)).toBeLessThan(0.01);
  });

  test('swings a little beyond where it is pulled, and never far', () => {
    const spring = new Spring(9, 0.25);
    let most = 0;
    for (let i = 0; i < 600; i++) {
      spring.move(1, 1 / 60);
      most = Math.max(most, spring.at);
    }
    expect(most).toBeGreaterThan(1.05);
    expect(most).toBeLessThan(1.6);
  });

  test.each([1 / 20, 0.5, 3])('stays in the picture when a frame takes %f seconds', (dt) => {
    const spring = new Spring(12, 0.2);
    for (let i = 0; i < 400; i++) {
      spring.move(i % 7 < 3 ? 1 : 0, dt);
      expect(Math.abs(spring.at)).toBeLessThan(2);
    }
  });
});

describe('the star', () => {
  test('goes through every one of its corners in one line before it closes', () => {
    for (let points = 3; points <= 14; points++) {
      const step = starStep(points);
      const seen = new Set(Array.from({ length: points }, (_, i) => (i * step) % points));
      expect(seen.size, `${points} corners`).toBe(points);
      const [first, last] = [starCorner(0, points), starCorner(points, points)];
      expect(last[0]).toBeCloseTo(first[0]);
      expect(last[1]).toBeCloseTo(first[1]);
    }
  });

  test('is a star and not a plain polygon wherever that can be', () => {
    expect([3, 4, 6].map(starStep)).toEqual([1, 1, 1]);
    for (const points of [5, 7, 8, 9, 10, 11, 12, 13, 14]) expect(starStep(points)).toBeGreaterThan(1);
  });
});

describe('the mirrors', () => {
  test('each has an even number of petals that its own symmetry can hold', () => {
    for (const { name, sides, petals } of MIRRORS) expect(petals % sides, name).toBe(0);
  });
});
