import { describe, expect, test } from 'vitest';
import { DYES, PALETTES, blendPalettes, dyes, hueOf, luminance } from '../src/render/palette';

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

  test('every palette gives five loud dyes that go once round the colour wheel', () => {
    for (const p of PALETTES) {
      const mixed = dyes(p.stops);
      expect(mixed).toHaveLength(DYES);
      const hues = mixed.map(hueOf);
      for (let i = 1; i < DYES; i++) expect(hues[i], `${p.name} dye ${i}`).toBeGreaterThanOrEqual(hues[i - 1]);
      for (const c of mixed) expect(Math.min(...c) / Math.max(...c), p.name).toBeLessThan(0.17);
    }
  });

  test('dyes keep the hue of the palette, and none is far lighter than another', () => {
    for (const p of PALETTES) {
      const mixed = dyes(p.stops);
      const nearest = Math.min(...mixed.map((c) => Math.abs(hueOf(c) - hueOf(p.stops[2]))));
      expect(nearest, p.name).toBeLessThan(0.02);
      const light = mixed.map(luminance);
      expect(Math.max(...light) / Math.min(...light), p.name).toBeLessThan(6);
    }
  });

  test('no dye is the saturated red that must not flash', () => {
    for (const p of PALETTES) for (const [r, g, b] of dyes(p.stops)) expect(r / (r + g + b), p.name).toBeLessThan(0.78);
  });
});
