import { describe, expect, test } from 'vitest';
import { RECIPES, ringOf } from '../src/scenes/petals';

const rings = Array.from({ length: 400 }, (_, n) => ringOf(n, n % RECIPES));

describe('rings of petals', () => {
  test('are the same each time they are asked for', () => {
    expect(ringOf(17, 3)).toEqual(ringOf(17, 3));
  });

  test('have petals that share one symmetry, so that the whole stays a mandala', () => {
    for (const r of rings) expect(r.petals % 4).toBe(0);
  });

  test('never have the colour of the ring before', () => {
    for (let recipe = 0; recipe < RECIPES; recipe++) {
      for (let n = 1; n < 200; n++) expect(ringOf(n, recipe).dye).not.toBe(ringOf(n - 1, recipe).dye);
    }
  });

  test('keep every shape within what can be drawn', () => {
    for (const r of rings) {
      expect(r.petals).toBeGreaterThanOrEqual(8);
      expect(r.petals).toBeLessThanOrEqual(32);
      expect(r.widest).toBeGreaterThan(0.2);
      expect(r.widest).toBeLessThan(0.85);
      expect(Math.abs(r.curl)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(r.spin)).toBeLessThanOrEqual(1);
    }
  });
});
