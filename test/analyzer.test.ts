import { describe, expect, test } from 'vitest';
import { Analyzer } from '../src/audio/analyzer';
import { WAVE_POINTS } from '../src/audio/types';
import { MusicTracker } from '../src/music/tracker';
import { RATE, fourOnFloor } from './signals';

const tone = (hz: number, seconds: number, gain: number) =>
  Float32Array.from({ length: Math.round(RATE * seconds) }, (_, i) => gain * Math.sin((2 * Math.PI * hz * i) / RATE));
const waves = (samples: Float32Array) => new Analyzer(RATE).push(samples).map((f) => f.waveform);

describe('waveform', () => {
  test('stands still for a steady tone', () => {
    const late = waves(tone(110, 2, 0.5)).slice(-20);
    for (const w of late) {
      expect(w).toHaveLength(WAVE_POINTS);
      expect(Math.abs(w[0])).toBeLessThan(0.12); // starts where the wave crosses zero
      expect(w[8]).toBeGreaterThan(w[0]); // going up
      for (let i = 0; i < WAVE_POINTS; i++) expect(Math.abs(w[i] - late[0][i])).toBeLessThan(0.15);
    }
  });

  test('fills the same height whether the track is loud or quiet', () => {
    for (const gain of [0.9, 0.05]) {
      const w = waves(tone(110, 2, gain)).at(-1)!;
      expect(Math.max(...w)).toBeGreaterThan(0.8);
      expect(Math.max(...w.map(Math.abs))).toBeLessThanOrEqual(1);
    }
  });

  test('is flat in silence', () => {
    expect(Math.max(...waves(new Float32Array(RATE)).at(-1)!.map(Math.abs))).toBe(0);
  });
});

describe('a damaged recording', () => {
  // Files of decimal numbers can hold some that are not numbers, or are far too large, and hours of music may follow.
  test.each([NaN, Infinity, -Infinity, 1e30])('with samples of %d is silent there, and followed as well as ever afterwards', (bad) => {
    const samples = fourOnFloor(126, 24);
    samples.fill(bad, RATE * 6, RATE * 6 + 100);
    const frames = new Analyzer(RATE).push(samples);
    const tracker = new MusicTracker({ reducedMotion: false });
    for (const f of frames) {
      tracker.add([f]);
      const { spectrum, waveform, ...rest } = tracker.update(f.time, 512 / RATE);
      for (const [name, value] of Object.entries(rest)) if (typeof value === 'number') expect(value, `${name} at ${f.time.toFixed(1)} s`).toSatisfy(Number.isFinite);
      expect([...spectrum, ...waveform].every(Number.isFinite), `sound at ${f.time.toFixed(1)} s`).toBe(true);
    }
    const last = tracker.update(24, 0);
    expect(last.level).toBeGreaterThan(0.3);
    expect(last.bpm).toBeCloseTo(126, 0);
  });
});
