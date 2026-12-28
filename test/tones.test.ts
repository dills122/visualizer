import { describe, expect, test } from 'vitest';
import { Analyzer } from '../src/audio/analyzer';
import { ToneFinder } from '../src/audio/tones';
import { TONES } from '../src/audio/types';
import { RATE, noise, sine } from './signals';

const WINDOW = 2048;

/** What stands out at the end of a sound, the loudest first. */
function tonesOf(left: Float32Array, right = left) {
  const finder = new ToneFinder(RATE, WINDOW, 86);
  let found: Float32Array = new Float32Array(TONES * 4);
  for (let end = WINDOW; end <= left.length; end += 512) {
    found = finder.find(left.subarray(end - WINDOW, end), right.subarray(end - WINDOW, end), 0);
  }
  return Array.from({ length: TONES }, (_, i) => {
    const [pitch, level, place, width] = found.subarray(i * 4, i * 4 + 4);
    return { hz: 30 * (16000 / 30) ** pitch, level, place, width };
  }).filter((t) => t.level > 0);
}
const gain = (sound: Float32Array, by: number) => sound.map((v) => v * by);
const add = (...sounds: Float32Array[]) => sounds[0].map((_, i) => sounds.reduce((sum, s) => sum + s[i], 0));

describe('tones', () => {
  test.each([110, 440, 1234, 5000])('find a note of %d Hz to within a sixth of a semitone', (hz) => {
    const [first] = tonesOf(sine(hz, 0.5));
    expect(Math.abs(12 * Math.log2(first.hz / hz))).toBeLessThan(1 / 6);
    expect(first.level).toBeGreaterThan(0.95);
  });

  test('hear one note as one tone', () => {
    expect(tonesOf(sine(440, 0.5))).toHaveLength(1);
  });

  test('tell where a note stands between the speakers', () => {
    const a = sine(500, 0.5);
    const placed = (left: number, right: number) => tonesOf(gain(a, left), gain(a, right))[0].place;
    expect(placed(1, 1)).toBeCloseTo(0, 5);
    expect(placed(1, 0)).toBeCloseTo(-1, 5);
    expect(placed(0, 1)).toBeCloseTo(1, 5);
    expect(placed(0.4, 0.8)).toBeGreaterThan(0.2);
    expect(placed(0.4, 0.8)).toBeLessThan(0.6);
  });

  test('keep two players at their own places', () => {
    const [low, high] = [sine(330, 0.5, 0.4), sine(2000, 0.5, 0.2)];
    const found = tonesOf(add(low, gain(high, 0.1)), add(gain(low, 0.1), high));
    expect(found.find((t) => Math.abs(t.hz - 330) < 10)!.place).toBeLessThan(-0.7);
    expect(found.find((t) => Math.abs(t.hz - 2000) < 30)!.place).toBeGreaterThan(0.7);
  });

  test('tell a wide sound from a narrow one', () => {
    const same = noise(0.5, 0.3, 1);
    const average = (found: ReturnType<typeof tonesOf>) => found.reduce((sum, t) => sum + t.width, 0) / found.length;
    expect(average(tonesOf(same))).toBeLessThan(0.02);
    expect(average(tonesOf(same, noise(0.5, 0.3, 2)))).toBeGreaterThan(0.4);
    // A note on one side only comes from one point.
    expect(tonesOf(sine(500, 0.5), sine(500, 0.5, 0))[0].width).toBeLessThan(0.05);
  });

  test('scatter a burst of noise over many pitches', () => {
    const found = tonesOf(noise(0.5, 0.3));
    expect(found.length).toBe(TONES);
    expect(new Set(found.map((t) => Math.floor(Math.log2(t.hz)))).size).toBeGreaterThanOrEqual(5);
  });

  test('find nothing in silence', () => {
    expect(tonesOf(new Float32Array(RATE / 2))).toHaveLength(0);
  });

  test('come with every frame of the analysis, on both sides', () => {
    const analyzer = new Analyzer(RATE);
    const a = sine(700, 1);
    const frames = analyzer.push(gain(a, 0.55), gain(a, 1), gain(a, 0.1));
    const { tones } = frames[frames.length - 1];
    expect(tones[1]).toBeGreaterThan(0.9);
    expect(tones[2]).toBeLessThan(-0.7);
    const mono = new Analyzer(RATE).push(a);
    expect(mono[mono.length - 1].tones[2]).toBeCloseTo(0, 5);
  });
});
