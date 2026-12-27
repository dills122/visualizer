import { describe, expect, test } from 'vitest';
import { Analyzer } from '../src/audio/analyzer';
import type { FeatureFrame } from '../src/audio/types';
import { RATE, concat, fourOnFloor, pad, padWithFaintBass, songWithDrop } from './signals';

const run = (x: Float32Array) => new Analyzer(RATE).push(x);
const drops = (frames: FeatureFrame[]) => frames.filter((f) => f.drop).map((f) => f.time);
const meanIntensity = (frames: FeatureFrame[], from: number, to: number) => {
  const part = frames.filter((f) => f.time >= from && f.time < to);
  return part.reduce((sum, f) => sum + f.intensity, 0) / part.length;
};

describe('sections', () => {
  test.each([90, 128, 174])('finds the drop at %i BPM, once', (bpm) => {
    const song = songWithDrop(bpm);
    const found = drops(run(song.samples));
    expect(found).toHaveLength(1);
    expect(Math.abs(found[0] - song.dropAt)).toBeLessThan(1);
  });

  test('is calm in the breakdown and full after the drop', () => {
    const song = songWithDrop(128);
    const frames = run(song.samples);
    expect(meanIntensity(frames, song.breakAt + 2, song.dropAt)).toBeLessThan(0.4);
    expect(meanIntensity(frames, song.dropAt + 2, song.end)).toBeGreaterThan(0.7);
  });

  test('a steady beat has no drops', () => {
    expect(drops(run(fourOnFloor(124, 60)))).toEqual([]);
  });

  test('a bar of silence is not a breakdown', () => {
    const fill = concat(fourOnFloor(128, 30), new Float32Array(2 * RATE), fourOnFloor(128, 20));
    expect(drops(run(fill))).toEqual([]);
  });

  test('a pad on its own has no drops', () => {
    expect(drops(run(pad(40)))).toEqual([]);
  });

  test.each([0.004, 0.02])('faint bass coming and going under a pad is not a drop (%f)', (bass) => {
    expect(drops(run(padWithFaintBass(64, bass)))).toEqual([]);
  });

  test('seeking to a groove finds the beat again without a false drop', () => {
    const song = songWithDrop(128);
    const a = new Analyzer(RATE);
    a.push(song.samples.subarray(0, Math.round((song.dropAt - 3) * RATE))); // leave from mid-breakdown
    a.reset(100);
    const frames = a.push(fourOnFloor(140, 30));
    expect(frames[0].time).toBeCloseTo(100, 1);
    expect(drops(frames)).toEqual([]);
    const later = frames.find((f) => f.time >= 108)!;
    expect(Math.abs(60 / later.beat.period / 140 - 1)).toBeLessThan(0.02);
    expect(later.beat.confidence).toBeGreaterThan(0.5);
  });

  test('intensity stays within 0..1 through silence', () => {
    for (const f of run(concat(new Float32Array(RATE), fourOnFloor(128, 6), new Float32Array(RATE * 4)))) {
      expect(f.intensity).toBeGreaterThanOrEqual(0);
      expect(f.intensity).toBeLessThanOrEqual(1);
    }
  });
});
