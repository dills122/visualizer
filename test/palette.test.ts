import { describe, expect, test } from 'vitest';
import { PALETTES, blendPalettes, luminance } from '../src/render/palette';

describe('palettes', () => {
  test('there are several, each with five stops from near black to near white', () => {
    expect(PALETTES.length).toBeGreaterThanOrEqual(5);
    for (const p of PALETTES) {
      expect(p.stops).toHaveLength(5);
      const light = p.stops.map(luminance);
      expect(light[0], p.name).toBeLessThan(0.03);
      expect(light[4], p.name).toBeGreaterThan(0.5);
      for (let i = 1; i < 5; i++) expect(light[i], `${p.name} stop ${i}`).toBeGreaterThan(light[i - 1]);
    }
  });

  test('blending starts at one palette and ends at the other', () => {
    const [a, b] = PALETTES;
    expect(blendPalettes(a, b, 0)[2]).toEqual(a.stops[2]);
    expect(blendPalettes(a, b, 1)[2]).toEqual(b.stops[2]);
  });
});
