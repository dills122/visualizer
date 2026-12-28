import { describe, expect, test } from 'vitest';
import { Analyzer } from '../src/audio/analyzer';
import type { FeatureFrame } from '../src/audio/types';
import { RATE, breakbeat, concat, drone, fourOnFloor, mixed, noise, over, pad, scale, sine, singing } from './signals';

const run = (x: Float32Array) => new Analyzer(RATE).push(x);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const between = (frames: FeatureFrame[], from: number, to: number) => frames.filter((f) => f.time > from && f.time < to);
const times = (frames: FeatureFrame[], of: 'note' | 'snare') => frames.filter((f) => f[of] > 0).map((f) => f.time);
/** How many of `wanted` have something of `found` from just before to a tenth of a second after. */
const caught = (found: number[], wanted: number[]) => wanted.filter((t) => found.some((f) => f > t - 0.03 && f < t + 0.11)).length;
const height = (hz: number) => Math.log2(hz / 98) / 3.5;

const song = singing(124, 14);
const beat = mixed(pad(14), fourOnFloor(124, 14));
const settled = song.notes.filter((n) => n.at > 1.5);

describe('singing', () => {
  test.each([['alone', song.samples], ['over a beat', over(beat, song.samples)], ['over a beat twice as loud', over(beat, song.samples, -6)]])(
    'every syllable is noticed, %s', (_, samples) => {
      expect(caught(times(run(samples), 'note'), settled.map((n) => n.at))).toBeGreaterThanOrEqual(settled.length - 1);
    });

  test('it knows which note is sung', () => {
    const frames = run(over(beat, song.samples));
    const right = settled.filter((n) => {
      const off = between(frames, n.at + 0.12, n.at + n.seconds).map((f) => Math.abs(f.pitch - height(n.hz)) * 42).sort((a, b) => a - b);
      return off[off.length >> 1] < 1; // less than a semitone
    });
    expect(right.length).toBeGreaterThanOrEqual(settled.length - 3);
  });

  test('the voice stands out from the beat, and falls away between phrases', () => {
    const drums = fourOnFloor(124, 14);
    const frames = run(over(drums, song.samples));
    const sung = mean(settled.flatMap((n) => between(frames, n.at + 0.08, n.at + n.seconds).map((f) => f.lead)));
    expect(sung).toBeGreaterThan(0.45);
    expect(mean(between(run(drums), 2, 13).map((f) => f.lead))).toBeLessThan(sung / 5);
    const pauses = frames.filter((f) => f.time > 1.5 && f.time < 13 && !song.notes.some((n) => f.time > n.at && f.time < n.at + n.seconds + 0.06));
    expect(mean(pauses.map((f) => f.lead))).toBeLessThan(sung / 3);
  });

  test('quiet and loud masters look the same', () => {
    const loud = run(over(beat, song.samples));
    const quiet = run(scale(over(beat, song.samples), 0.1));
    expect(Math.abs(mean(loud.map((f) => f.lead)) - mean(quiet.map((f) => f.lead)))).toBeLessThan(0.05);
    expect(Math.abs(times(loud, 'note').length - times(quiet, 'note').length)).toBeLessThanOrEqual(3);
  });
});

describe('what is no tune', () => {
  test('drums alone are no notes', () => {
    expect(times(run(fourOnFloor(124, 10)), 'note').filter((t) => t > 1).length).toBeLessThanOrEqual(2);
  });

  test('a tone that goes on and on under a beat sinks into the background', () => {
    const frames = run(over(fourOnFloor(124, 16), sine(440, 16)));
    expect(mean(between(frames, 10, 16).map((f) => f.lead))).toBeLessThan(0.5 * mean(between(frames, 0.2, 1).map((f) => f.lead)));
  });

  test('a tone that is held is one note', () => {
    expect(times(run(sine(440, 10)), 'note').filter((t) => t > 1)).toEqual([]);
  });

  test('a slow drone has no notes', () => {
    expect(times(run(drone(12)), 'note').filter((t) => t > 1).length).toBeLessThanOrEqual(2);
  });

  test.each([['silence', new Float32Array(RATE * 3)], ['noise at -80 dBFS', noise(3, 1e-4)]])('%s stays dark', (_, samples) => {
    for (const f of run(samples)) {
      expect(Number.isFinite(f.pitch)).toBe(true);
      for (const v of [f.lead, f.note, f.snare]) expect(v).toBeLessThan(0.02);
    }
  });

  test('nothing is left soon after the music stops', () => {
    for (const f of between(run(concat(song.samples, new Float32Array(RATE * 2))), 15, 16)) expect(f.lead).toBeLessThan(0.02);
  });
});

describe('snares', () => {
  const frames = run(breakbeat(120, 14));
  const snares = Array.from({ length: 13 }, (_, i) => i + 0.5).filter((t) => t > 1);
  const kicks = Array.from({ length: 7 }, (_, bar) => [bar * 2, bar * 2 + 1.25]).flat().filter((t) => t > 1 && t < 13);

  test('each is caught', () => {
    expect(caught(times(frames, 'snare'), snares)).toBe(snares.length);
  });

  test('a kick is none', () => {
    expect(caught(times(frames, 'snare'), kicks)).toBeLessThanOrEqual(1);
  });

  test('nor is a voice, but for a very breathy syllable', () => {
    expect(times(run(song.samples), 'snare').filter((t) => t > 1.5).length).toBeLessThanOrEqual(3);
  });
});
