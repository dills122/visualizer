import { describe, expect, test } from 'vitest';
import { Analyzer } from '../src/audio/analyzer';
import type { FeatureFrame } from '../src/audio/types';
import { RATE, breakbeat, concat, dottedBreak, dottedRiff, drone, fourOnFloor, noise, pad, slowHop } from './signals';

const run = (x: Float32Array) => new Analyzer(RATE).push(x);
const last = (frames: FeatureFrame[]) => frames[frames.length - 1];
const at = (frames: FeatureFrame[], t: number) => frames.find((f) => f.time >= t)!;
const bpm = (f: FeatureFrame) => 60 / f.beat.period;

describe('tempo', () => {
  test.each([80, 100, 124, 140, 174, 180])('finds %i BPM within 8 seconds', (truth) => {
    const f = at(run(fourOnFloor(truth, 10)), 8);
    expect(Math.abs(bpm(f) / truth - 1)).toBeLessThan(0.02);
    expect(f.beat.confidence).toBeGreaterThan(0.5);
  });

  test('follows a drum and bass break at full or half time', () => {
    const f = last(run(breakbeat(174, 14)));
    const error = Math.min(Math.abs(bpm(f) / 174 - 1), Math.abs(bpm(f) / 87 - 1));
    expect(error).toBeLessThan(0.02);
    expect(f.beat.confidence).toBeGreaterThan(0.4);
  });

  test.each([72, 80, 88])('hears slow hip-hop at %i BPM, not at twice that', (truth) => {
    for (const f of run(slowHop(truth, 24)).filter((g) => g.time > 14)) {
      expect(Math.abs(bpm(f) / truth - 1), `heard ${bpm(f).toFixed(1)} at ${f.time.toFixed(1)} s`).toBeLessThan(0.02);
      expect(f.beat.confidence).toBeGreaterThan(0.4);
    }
  });

  test('stays at full speed when the drums of a fast song pause', () => {
    const beat = 60 / 160;
    const frames = run(concat(fourOnFloor(160, 40 * beat), pad(16 * beat), fourOnFloor(160, 40 * beat)));
    for (const f of frames.filter((g) => g.time > 8 && g.beat.confidence > 0.35)) {
      expect(Math.abs(bpm(f) / 160 - 1), `heard ${bpm(f).toFixed(1)} at ${f.time.toFixed(1)} s`).toBeLessThan(0.02);
    }
  });

  test.each([168, 176])('is not fooled by a rhythm that repeats every beat and a half (%i BPM)', (truth) => {
    const f = last(run(dottedBreak(truth, 16)));
    const error = Math.min(Math.abs(bpm(f) / truth - 1), Math.abs(bpm(f) / (truth / 2) - 1));
    expect(error, `heard ${bpm(f).toFixed(1)}`).toBeLessThan(0.02);
  });

  test.each([100, 124, 174])('puts beats on the kicks at %i BPM', (truth) => {
    const period = 60 / truth;
    const offset = 0.21; // so a grid that starts at zero is wrong
    for (const f of run(fourOnFloor(truth, 20, { from: offset })).filter((g) => g.time > 10)) {
      expect(f.beat.confidence).toBeGreaterThan(0.5);
      const beats = (f.beat.anchor - offset) / period;
      expect(Math.abs(beats - Math.round(beats)) * period).toBeLessThan(0.025);
    }
  });

  test.each([
    ['a beatless pad', pad(20)],
    ['a low drone', drone(24)],
    ['white noise', noise(20, 0.3)],
    ['silence', new Float32Array(RATE * 10)],
  ])('%s has no tempo', (_, samples) => {
    for (const f of run(samples).filter((g) => g.time > 3)) expect(f.beat.confidence).toBeLessThan(0.3);
  });

  test('is not fooled by chords every three sixteenths', () => {
    const f = last(run(dottedRiff(125, 16)));
    expect(Math.abs(bpm(f) / 125 - 1), `heard ${bpm(f).toFixed(1)}`).toBeLessThan(0.02);
  });

  test('keeps the tempo when such a riff takes over from the drums', () => {
    const frames = run(concat(fourOnFloor(125, 57.6), dottedRiff(125, 24, 0.08)));
    for (const f of frames.filter((g) => g.time > 60 && g.beat.confidence > 0.35)) {
      expect(Math.abs(bpm(f) / 125 - 1), `heard ${bpm(f).toFixed(1)} at ${f.time.toFixed(0)} s`).toBeLessThan(0.02);
    }
  });

  test.each([100, 128, 140])('stays right as the drums return after a breakdown (%i BPM)', (truth) => {
    const beat = 60 / truth;
    const frames = run(concat(fourOnFloor(truth, 32 * beat), pad(20 * beat), fourOnFloor(truth, 40 * beat)));
    for (const f of frames.filter((g) => g.time > 54 * beat && g.beat.confidence > 0.35)) {
      expect(Math.abs(bpm(f) / truth - 1), `heard ${bpm(f).toFixed(1)}, beat ${(f.time / beat).toFixed(0)}`).toBeLessThan(0.02);
    }
  });

  test('locks on again after the tempo changes', () => {
    const f = last(run(concat(fourOnFloor(124, 20), fourOnFloor(140, 10))));
    expect(Math.abs(bpm(f) / 140 - 1)).toBeLessThan(0.02);
    expect(f.beat.confidence).toBeGreaterThan(0.5);
  });

  test('the grid does not jump while it is locked', () => {
    const frames = run(fourOnFloor(126, 30)).filter((f) => f.time > 10);
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1].beat;
      const b = frames[i].beat;
      const drift = ((b.anchor - a.anchor) / b.period) % 1;
      expect(Math.min(Math.abs(drift), 1 - Math.abs(drift)) * b.period).toBeLessThan(0.012);
    }
  });
});
