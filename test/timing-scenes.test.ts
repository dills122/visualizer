import { expect, test } from 'vitest';
import type { WebGPURenderer } from 'three/webgpu';
import { MusicTracker } from '../src/music/tracker';
import { Rota } from '../src/render/rota';
import { MusicUniforms } from '../src/render/uniforms';
import { ReefSeeds } from '../src/scenes/coral';
import { trailMode } from '../src/scenes/ensemble';
import { RailGates } from '../src/scenes/rails';
import { createUndertow } from '../src/scenes/undertow';

test('Rails uses one kick onset for sleepers and distant gates, with no delayed gate on a sustained hit', () => {
  const gates = new RailGates();
  const step = (kick: number, distance: number, daring = true) =>
    gates.step({ dt: 0.3, kick, bpm: 0, locked: false, beatCount: 0 }, distance, daring);
  expect(step(0, 7)).toBe(false);
  expect(step(0.5, 0.2)).toBe(true);
  expect(gates.kickAge).toBe(0);
  expect(gates.freeGateAge).toBe(0);
  expect(step(0, 0.5)).toBe(false);
  expect(step(1, 3)).toBe(false);
  expect(step(1, 6)).toBe(false);
  expect(step(0, 1)).toBe(false);
  expect(step(0.5, 7, false)).toBe(false);
  expect(step(0, 1)).toBe(false);
  expect(step(1, 7, false)).toBe(true);
});

test('Rails keeps its half-time gate spacing at fast locked tempos', () => {
  const gates = new RailGates();
  const answers = Array.from({ length: 6 }, (_, beatCount) =>
    gates.step({ beatCount, locked: true, dt: 0.375, kick: 1, bpm: 160 }, 7, true));
  expect(answers).toEqual([true, false, true, false, true, false]);
});

test('Coral plants smaller, spaced rings on isolated kicks before lock and resumes on the beat', () => {
  const seeds = new ReefSeeds();
  const step = (kick: number, dt: number, locked = false, beatCount = 0, motion = 1) =>
    seeds.step({ kick, dt, locked, beatCount }, motion);
  expect(step(0, 0)).toBe(1);
  expect(step(0.2, 0.7)).toBe(0);
  const size = step(0.7, 0.1);
  expect(size).toBeGreaterThan(0);
  expect(size).toBeLessThan(1);
  expect(step(0.7, 0.4)).toBe(0);
  expect(step(0, 0.1)).toBe(0);
  expect(step(0.7, 0.1, false, 0, 0.45)).toBeLessThan(size);
  expect(step(0, 0.02)).toBe(0);
  expect(step(0.9, 0.1)).toBe(0);
  expect(step(0, 0.45, true, 1)).toBe(1);
  expect(step(1, 0.5, true, 1)).toBe(0);
  expect(step(1, 0.05, true, 2)).toBe(1);
});

test('Ensemble keeps a trail mode through negative phrase alignment', () => {
  expect([-4, -3, -2, -1, 0, 1, 2, 3].map(trailMode)).toEqual([2, 0, 1, 2, 0, 1, 2, 0]);
});

test('waiting for a cue neither reshuffles a rota nor pauses a crossfade', () => {
  const span = { hold: [1, 1], cross: [2, 2] } as const;
  const plain = new Rota(9, span, 4);
  const cued = new Rota(9, span, 4);
  expect(plain.move(1)).toBe(true);
  expect(cued.move(0.5, true)).toBe(false);
  expect(cued.move(1, false)).toBe(false);
  expect(cued.move(1, false)).toBe(false);
  expect(cued.move(0.1, true)).toBe(true);
  expect(cued.to).toBe(plain.to);
  expect(cued.share).toBe(0);
  cued.move(1, false);
  expect(cued.share).toBe(0.5);
  cued.move(1, false);
  expect(cued.share).toBe(1);
});

test('Undertow redraws the flow maps on a phrase, on losing lock or at the start of a drop', () => {
  const m = new MusicTracker({ reducedMotion: false }).update(0, 0);
  const show = createUndertow({ uniforms: new MusicUniforms(), quality: 'low' });
  const draws: unknown[] = [];
  const renderer = { setRenderTarget() {}, render(item: unknown) { draws.push(item); } } as unknown as WebGPURenderer;
  const frame = (dt: number, phrase: number, locked = true, drop = 0) => {
    draws.length = 0;
    show.update({ ...m, locked, bpm: locked ? 120 : 0, dt, drop, phrase }, renderer);
  };
  frame(0, 0);
  const chart = draws[0];
  const charts = () => draws.filter(x => x === chart).length;
  expect(charts()).toBe(2);
  frame(20, 0);
  expect(charts()).toBe(0);
  frame(0.01, 1);
  expect(charts()).toBe(2);
  frame(16, 1);
  frame(20, 1);
  expect(charts()).toBe(0);
  frame(0.01, 1, false);
  expect(charts()).toBe(2);
  frame(16, 1);
  frame(0.01, 2, true, 1);
  expect(charts()).toBe(2);
  frame(0.01, 2, true, 1);
  expect(charts()).toBe(0);
  show.dispose();
});
