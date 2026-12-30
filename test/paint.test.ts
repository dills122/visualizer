import { describe, expect, test } from 'vitest';
import { PaintRhythm } from '../src/scenes/paint';

const quiet = { dt: 1 / 60, beatCount: 0, locked: false, level: 0, kick: 0 };

describe.each([0.6, 0.33])('paint spaced by %s seconds', (spacing) => {
  test('only falls on fresh beats, skipping hits too close together', () => {
    const paint = new PaintRhythm(spacing);
    const frames = [];
    for (let i = 0; i <= 120; i++) {
      const beatCount = Math.floor(i / 30);
      if (paint.strikes({ ...quiet, locked: true, level: 0.6, beatCount })) frames.push(i);
    }
    expect(frames).toEqual(spacing === 0.6 ? [30, 90] : [30, 60, 90, 120]);
  });

  test('quiet and a held negative count never trigger paint', () => {
    const paint = new PaintRhythm(spacing);
    for (let i = 0; i < 720; i++) {
      const locked = i >= 360;
      const beatCount = i < 600 ? Math.floor(i / 30) : -1;
      expect(paint.strikes({ ...quiet, locked, beatCount, level: i < 600 ? 0 : 0.5 })).toBe(false);
    }
    expect(paint.strikes({ ...quiet, locked: true, beatCount: 0, level: 0.5 })).toBe(true);
  });

  test('a kick and a swell work without a tempo and a sustained chord never repeats', () => {
    const paint = new PaintRhythm(spacing);
    const chord = { ...quiet, level: 0.45 };
    expect(paint.strikes(chord)).toBe(true);
    for (let i = 0; i < 300; i++) expect(paint.strikes(chord)).toBe(false);
    expect(paint.strikes({ ...chord, kick: 0.9 })).toBe(true);
    // A swell during the cooldown is consumed, even if it is still loud when the paint is ready.
    for (let i = 0; i < 180; i++) expect(paint.strikes({ ...chord, level: 0.95 })).toBe(false);
  });
});
