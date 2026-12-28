import { describe, expect, test } from 'vitest';
import { Notes, heightOf } from '../src/scenes/singer';

describe('the singer', () => {
  test('a note is told once, though it rings on, and the next one again', () => {
    const notes = new Notes();
    const heard = [0, 0.9, 0.8, 0.6, 0.4, 0.95, 0.85, 0.1].map((note) => notes.begins({ note, dt: 0.1 }));
    expect(heard).toEqual([false, true, false, false, false, true, false, false]);
  });

  test('a quick run of notes never sets off three bursts a second', () => {
    const notes = new Notes();
    let bursts = 0;
    for (let i = 0; i < 600; i++) if (notes.begins({ note: i % 7 === 0 ? 1 : 0.5, dt: 1 / 60 })) bursts++;
    expect(bursts).toBeGreaterThan(18);
    expect(bursts).toBeLessThanOrEqual(26);
  });

  test('the voices of men, women and children stand well apart', () => {
    const at = (hz: number) => heightOf(Math.log2(hz / 98) / 3.5);
    expect(at(140)).toBeLessThan(-0.9);
    expect(Math.abs(at(330))).toBeLessThan(0.2);
    expect(at(600)).toBeGreaterThan(0.5);
    expect(at(5000)).toBe(1);
  });
});
