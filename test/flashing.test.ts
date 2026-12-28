import { describe, expect, test } from 'vitest';
import { holding, ACROSS, DOWN, cellLight, flashingArea, redFlashingArea, type LightFrame, type RedFrame } from '../tools/flashing';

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

describe('measuring red flashes, which are riskier than others', () => {
  type Rgb = [number, number, number];
  /** `colour` gives the light of a cell at a time, from 0 to 1. */
  const redFilm = (colour: (t: number, x: number) => Rgb): RedFrame[] =>
    Array.from({ length: 150 }, (_, i) => [i / 30, Array.from({ length: ACROSS * DOWN }, (_, c) => colour(i / 30, c % ACROSS))]);
  const swing = (t: number, hz: number, a: Rgb, b: Rgb): Rgb => {
    const k = 0.5 + 0.5 * Math.sin(t * hz * 2 * Math.PI);
    return [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * k) as Rgb;
  };
  const RED: Rgb = [0.4, 0.01, 0.01];

  test('pure red that comes and goes four times a second fails, though its light hardly changes', () => {
    const blue: Rgb = [0, 0.04, 0.9];
    expect(flashingArea(redFilm((t) => swing(t, 4, RED, blue)).map(([t, cells]) => [t, cells.map(([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b)]))).toBe(0);
    expect(redFlashingArea(redFilm((t) => swing(t, 4, RED, blue)))).toBe(1);
  });

  test('pure red counts too where it grows orange before it is cut off', () => {
    const pulse: Rgb[] = [[0.1, 0, 0], [0.2, 0.065, 0], [0, 0, 0], [0, 0, 0]];
    expect(redFlashingArea(redFilm((t) => pulse[Math.floor(((t * 5) % 1) * 4)]))).toBe(1);
  });

  test('pure red counts however bright it is, unlike white', () => {
    expect(redFlashingArea(redFilm((t) => swing(t, 5, [1, 0, 0], [0.85, 0, 0])))).toBe(1);
    expect(flashingArea(redFilm((t) => swing(t, 5, [1, 1, 1], [0.85, 0.85, 0.85])).map(([t, cells]) => [t, cells.map(([r]) => r)]))).toBe(0);
  });

  test('a red whose hue wavers round the limit is allowed', () => {
    expect(redFlashingArea(redFilm((t) => swing(t, 5, [0.6, 0.065, 0.065], [0.6, 0.085, 0.085])))).toBe(0);
  });

  test('twice a second is allowed', () => {
    expect(redFlashingArea(redFilm((t) => swing(t, 2, RED, [0, 0, 0])))).toBe(0);
  });

  test('orange, pink and other mixtures are not that red', () => {
    for (const colour of [[0.8, 0.3, 0.02], [0.8, 0.1, 0.35], [0.5, 0.5, 0.5]] as Rgb[]) {
      expect(redFlashingArea(redFilm((t) => swing(t, 5, colour, [0, 0, 0])))).toBe(0);
    }
  });

  test('a red that only trembles is allowed', () => {
    expect(redFlashingArea(redFilm((t) => swing(t, 5, RED, [0.36, 0.01, 0.01])))).toBe(0);
  });

  test('a small patch is allowed', () => {
    expect(redFlashingArea(redFilm((t, x) => (x < 2 ? swing(t, 5, RED, [0, 0, 0]) : [0, 0, 0])))).toBeLessThan(LIMIT);
  });
});

describe('the light of a cell', () => {
  const [w, h] = [ACROSS * 4, DOWN * 4];
  const picture = (at: (x: number, y: number) => [number, number, number]) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([...at(x, y), 255], (y * w + x) * 4);
    return cellLight(data, w, h);
  };

  test('is all that its pixels give, so stripes are as bright as the grey they blur into', () => {
    const stripes = picture((x) => (x % 2 ? [255, 255, 255] : [0, 0, 0]));
    const grey = picture(() => [186, 186, 186]); // gives half the light of white
    expect(stripes).toHaveLength(ACROSS * DOWN);
    expect(stripes[700][1]).toBeCloseTo(0.5, 2);
    expect(grey[700][1]).toBeCloseTo(0.5, 2);
  });

  test('is told for each cell and colour', () => {
    const cells = picture((x, y) => [x < 4 && y < 4 ? 255 : 0, 0, y >= h - 4 ? 255 : 0]);
    expect(cells[0]).toEqual([1, 0, 0]);
    expect(cells[1]).toEqual([0, 0, 0]);
    expect(cells[ACROSS * DOWN - 1]).toEqual([0, 0, 1]);
  });
});

describe('things that move', () => {
  /** Twice a second, half of the picture brightens while the other half darkens, all within a quarter of a second. */
  const moving = film((t, x, y) => {
    const late = ((x * 7 + y * 13) % 8) / 32;
    const swapped = Math.floor(Math.max(0, t - late) * 2) % 2;
    return (x + y) % 2 === swapped ? 0.6 : 0.2;
  });

  test('light one place while they darken the next, which is no flash each time', () => {
    expect(flashingArea(moving)).toBeLessThan(0.18);
  });

  test('do flash if every place changes too often', () => {
    const swapping = film((t, x, y) => ((x + y) % 2 === Math.floor(t * 10) % 2 ? 0.6 : 0.2));
    expect(flashingArea(swapping)).toBeGreaterThan(0.4);
  });
});

describe('how much the guard holds', () => {
  const shares = (seconds: number, share: (t: number) => number): [number, number][] =>
    Array.from({ length: seconds * 30 }, (_, i) => [i / 30, share(i / 30)]);

  test('is nothing where it never steps in', () => {
    expect(holding(shares(5, () => 0))).toEqual({ frames: 0, worst: 0, longest: 0 });
  });

  test('counts the frames, the worst of them, and the longest stretch in which it shows', () => {
    const h = holding(shares(5, (t) => (t >= 1 && t < 1.5 ? 0.3 : t >= 3 && t < 4 ? 0.1 : t >= 4.5 ? 0.02 : 0)));
    expect(h.frames).toBeCloseTo(0.4, 1);
    expect(h.worst).toBe(0.3);
    expect(h.longest).toBeCloseTo(1, 1); // the last half second is too small to be seen
  });
});
