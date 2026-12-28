import { describe, expect, test } from 'vitest';
import { Analyzer } from '../src/audio/analyzer';
import { Room } from '../src/audio/room';
import { MusicTracker } from '../src/music/tracker';
import { RATE, fourOnFloor } from './signals';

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

  test.each([NaN, Infinity, 1e30])('from a microphone, samples of %d are forgotten at once', (bad) => {
    const room = new Room(RATE);
    const samples = fourOnFloor(126, 12);
    samples.fill(bad, RATE, RATE + 100);
    let last: Float32Array = new Float32Array();
    for (let i = 0; i + 1024 <= samples.length; i += 1024) last = room.hear(samples.slice(i, i + 1024), i / RATE);
    expect([...last].every(Number.isFinite)).toBe(true);
    expect(Math.max(...last)).toBeLessThan(100);
    expect(room.music).toBe(true);
  });
});
