import { describe, expect, test } from 'vitest';
import { Analyzer } from '../src/audio/analyzer';
import { SPECTRUM_BINS, type FeatureFrame } from '../src/audio/types';
import { RATE, concat, drone, fourOnFloor, noise, scale, sine } from './signals';

const run = (x: Float32Array) => new Analyzer(RATE).push(x);
const after = (frames: FeatureFrame[], t: number) => frames.filter((f) => f.time > t);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const last = (frames: FeatureFrame[]) => frames[frames.length - 1];

describe('spectrum features', () => {
  test('a low sine reads as bass only', () => {
    const f = last(run(sine(60, 2)));
    expect(f.bass).toBeGreaterThan(0.8);
    expect(f.high).toBeLessThan(0.1);
  });

  test('a high sine reads as high only', () => {
    const f = last(run(sine(8000, 2)));
    expect(f.high).toBeGreaterThan(0.8);
    expect(f.bass).toBeLessThan(0.1);
  });

  test('the spectrum peaks where the sound is', () => {
    const peak = (hz: number) => {
      const s = Array.from(last(run(sine(hz, 1))).spectrum);
      expect(s).toHaveLength(SPECTRUM_BINS);
      return s.indexOf(Math.max(...s));
    };
    expect(peak(100)).toBeLessThan(peak(1000));
    expect(peak(1000)).toBeLessThan(peak(10000));
  });

  test('loud and quiet masters look the same', () => {
    const track = fourOnFloor(124, 10);
    const loud = mean(after(run(track), 3).map((f) => f.level));
    const quiet = mean(after(run(scale(track, 0.1)), 3).map((f) => f.level));
    expect(loud).toBeGreaterThan(0.1);
    expect(Math.abs(loud - quiet)).toBeLessThan(0.05);
  });

  test.each([
    ['digital silence', new Float32Array(RATE * 3)],
    ['noise at -80 dBFS', noise(3, 1e-4)],
  ])('%s stays dark', (_, samples) => {
    const frames = run(samples);
    expect(frames.length).toBeGreaterThan(200);
    for (const f of frames) {
      for (const v of [f.level, f.bass, f.mid, f.high, f.kick, f.hat, ...f.spectrum]) {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeLessThan(0.02);
      }
    }
  });

  test('settles within a second of the music stopping', () => {
    const frames = run(concat(fourOnFloor(124, 6), new Float32Array(RATE * 2)));
    for (const f of after(frames, 7)) expect(f.level).toBeLessThan(0.02);
  });

  test('every kick is reported once, and hats separately', () => {
    const frames = after(run(fourOnFloor(120, 12)), 4);
    const kicks = frames.filter((f) => f.kick > 0);
    const hats = frames.filter((f) => f.hat > 0);
    expect(kicks.length).toBe(16);
    expect(hats.length).toBeGreaterThanOrEqual(16);
    for (const k of kicks) {
      const beat = k.time / 0.5;
      expect(Math.abs(beat - Math.round(beat)) * 0.5).toBeLessThan(0.05);
    }
  });

  test('a low drone has no kicks', () => {
    expect(after(run(drone(24)), 3).filter((f) => f.kick > 0).length).toBeLessThan(3);
  });

  test('block size does not change the result', () => {
    const track = fourOnFloor(128, 4);
    const chunked = (size: number) => {
      const a = new Analyzer(RATE);
      const out: FeatureFrame[] = [];
      for (let i = 0; i < track.length; i += size) out.push(...a.push(track.subarray(i, i + size)));
      return out;
    };
    expect(chunked(128)).toEqual(chunked(4096));
  });
});
