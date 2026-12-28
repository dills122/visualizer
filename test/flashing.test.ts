import { describe, expect, test } from 'vitest';
import { ACROSS, DOWN, flashingArea, type LightFrame } from '../tools/flashing';

/** Five seconds at 30 fps; `light` gives the luminance of a cell at a time. */
const film = (light: (t: number, x: number, y: number) => number): LightFrame[] =>
  Array.from({ length: 150 }, (_, i) => {
    const t = i / 30;
    return [t, Array.from({ length: ACROSS * DOWN }, (_, c) => light(t, c % ACROSS, Math.floor(c / ACROSS)))];
  });
const pulse = (t: number, hz: number) => 0.3 + 0.2 * Math.sin(t * hz * 2 * Math.PI);
const LIMIT = 0.25;

describe('measuring flashes', () => {
  test('a whole screen flashing four or six times a second fails', () => {
    for (const hz of [4, 6]) expect(flashingArea(film((t) => pulse(t, hz)))).toBe(1);
  });

  test('twice a second is allowed, whatever the area', () => {
    expect(flashingArea(film((t) => pulse(t, 2)))).toBe(0);
  });

  test('changes under a tenth do not count', () => {
    expect(flashingArea(film((t) => 0.3 + 0.04 * Math.sin(t * 6 * 2 * Math.PI)))).toBe(0);
  });

  test('finds a small patch that fills much of one part of the view', () => {
    const area = flashingArea(film((t, x, y) => (x >= 16 && x < 24 && y >= 9 && y < 15 ? pulse(t, 5) : 0.1)));
    expect(area).toBeGreaterThan(LIMIT);
    expect(area).toBeLessThan(0.45);
  });

  test('a tiny patch is allowed', () => {
    expect(flashingArea(film((t, x, y) => (x < 4 && y < 4 ? pulse(t, 5) : 0.1)))).toBeLessThan(LIMIT);
  });

  test('a flash that sweeps across the view still counts', () => {
    expect(flashingArea(film((t, x) => pulse(t - x * 0.004, 4)))).toBeGreaterThan(LIMIT);
  });

  test('scattered points that twinkle in their own time are allowed', () => {
    const random = (x: number, y: number) => Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
    expect(flashingArea(film((t, x, y) => (random(x, y) < 0.3 ? pulse(t + random(y, x) * 3, 3.5 + random(x + 7, y)) : 0.1)))).toBeLessThan(LIMIT);
  });
});
