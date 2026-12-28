import { describe, expect, test } from 'vitest';
import { ACROSS, DOWN, Sheet } from '../src/scenes/sheet';

const at = (sheet: Sheet, x: number, y: number) => sheet.heights[y * ACROSS + x];
const largest = (sheet: Sheet) => Math.max(...sheet.heights.map(Math.abs));
const run = (sheet: Sheet, seconds: number, dt = 1 / 60) => { for (let t = 0; t < seconds; t += dt) sheet.move(dt); };

describe('the elastic sheet', () => {
  test('lies flat until something hits it', () => {
    const sheet = new Sheet();
    run(sheet, 2);
    expect(largest(sheet)).toBe(0);
  });

  test('a hit runs outward from where it lands, the same way to both sides', () => {
    const sheet = new Sheet();
    const [x, y] = [(ACROSS - 1) / 2, (DOWN - 1) / 2];
    sheet.hit(0, 0, 1);
    run(sheet, 0.05);
    const near = Math.abs(at(sheet, Math.floor(x), Math.floor(y)));
    expect(near).toBeGreaterThan(Math.abs(at(sheet, 2, Math.floor(y))) * 10);
    run(sheet, 0.5);
    expect(Math.abs(at(sheet, 3, Math.floor(y)))).toBeGreaterThan(0.001);
    for (let i = 0; i < ACROSS; i++) expect(at(sheet, i, 4)).toBeCloseTo(at(sheet, ACROSS - 1 - i, 4), 5);
  });

  test('comes to rest within a few seconds', () => {
    const sheet = new Sheet();
    sheet.hit(0.3, -0.2, 1);
    run(sheet, 8);
    expect(largest(sheet)).toBeLessThan(0.02);
  });

  test.each([1 / 144, 1 / 60, 1 / 20, 2])('never tears, hit eight times a second in frames of %f seconds', (dt) => {
    const sheet = new Sheet();
    for (let i = 0; i < 1000; i++) {
      if (i % Math.max(1, Math.round(0.125 / dt)) === 0) sheet.hit(Math.sin(i), Math.cos(i * 1.7), 1);
      sheet.move(dt);
      expect(largest(sheet)).toBeLessThan(1.5);
    }
  });
});
