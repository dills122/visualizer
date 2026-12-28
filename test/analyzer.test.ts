import { describe, expect, test } from 'vitest';
import { Analyzer } from '../src/audio/analyzer';
import { WAVE_POINTS } from '../src/audio/types';
import { RATE, fourOnFloor, pad, sine } from './signals';

const tone = (hz: number, seconds: number, gain: number) =>
  Float32Array.from({ length: Math.round(RATE * seconds) }, (_, i) => gain * Math.sin((2 * Math.PI * hz * i) / RATE));
const waves = (samples: Float32Array) => new Analyzer(RATE).push(samples).map((f) => f.waveform);

describe('joining a song halfway', () => {
  const beat = 60 / 124;
  const bass = [sine(55, 16, 0.3), pad(16)];
  const song = fourOnFloor(124, 16).map((v, i) => 0.6 * v + bass[0][i] + bass[1][i]); // a bass line that never stops
  const join = 10.3 * beat;
  const joined = new Analyzer(RATE, join).push(song.subarray(Math.round(join * RATE)));
  const kicks = joined.filter((f) => f.kick > 0).map((f) => f.time);

  test('finds the kicks at once: what sounds already is no hit to measure them by', () => {
    const wanted = Array.from({ length: 10 }, (_, i) => (11 + i) * beat);
    const missed = wanted.filter((at) => !kicks.some((t) => t > at - 0.01 && t < at + 0.07));
    expect(missed).toEqual([]);
  });

  test('takes the moment of joining for no hit', () => {
    expect(kicks.filter((t) => t < 10.9 * beat)).toEqual([]);
  });
});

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
