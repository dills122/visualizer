import type { WebGPURenderer } from 'three/webgpu';
import { expect, test, vi } from 'vitest';
import { MusicTracker } from '../src/music/tracker';
import { MusicUniforms } from '../src/render/uniforms';
import { createGaze } from '../src/scenes/gaze';
import type { SceneFactory } from '../src/scenes/scene';
import { createSlime } from '../src/scenes/slime';

// Watch the scene's inputs to the shaders, without relying on the order they were made in.
const inputs = vi.hoisted(() => new Set<{ value: number }>());
vi.mock('../src/render/tsl', async (load) => {
  const real = await load<typeof import('../src/render/tsl')>();
  return { ...real, uniform: (...args: unknown[]) => {
    const input = real.uniform(...args);
    if (typeof args[0] === 'number') inputs.add(input);
    return input;
  } };
});
const renderer = { setRenderTarget() {}, render() {}, compute() {}, autoClear: true } as unknown as WebGPURenderer;

function open(make: SceneFactory) {
  const uniforms = new MusicUniforms();
  inputs.clear();
  const scene = make({ uniforms, quality: 'low' });
  scene.resize(640, 360);
  const m = { ...new MusicTracker({ reducedMotion: false }).update(0, 0), dt: 1 / 60 };
  const play = (phrase: number, drop = 0, frames = 1) => {
    for (let i = 0; i < frames; i++) {
      Object.assign(m, { phrase, drop, time: m.time + m.dt });
      uniforms.update(m);
      scene.update(m, renderer);
    }
  };
  const inputAt = (v: number) => {
    const found = [...inputs].filter((x) => x.value === v);
    expect(found).toHaveLength(1);
    return found[0];
  };
  return { uniforms, play, inputAt, scene };
}

test('Slime honours reduced motion immediately and bursts only on fresh drops after it is turned off', () => {
  const { uniforms, play, inputAt, scene } = open(createSlime);
  const wave = inputAt(9);
  play(0);
  play(1, 1);
  const burst = inputAt(1);
  play(1, 1);
  expect(burst.value).toBe(0);
  play(1);
  uniforms.reducedMotion = true;
  play(2, 1);
  expect(burst.value).toBe(0);
  expect(wave.value).toBe(0);
  play(2, 0, 180);
  play(3, 1);
  expect(burst.value).toBe(0);
  uniforms.reducedMotion = false;
  play(3, 1, 6);
  expect(burst.value).toBe(0);
  play(3);
  play(4, 1);
  expect(burst.value).toBeGreaterThan(0);
  expect(burst.value).toBeLessThan(1);
  play(4, 0, 180);
  play(5, 1);
  expect(burst.value).toBeCloseTo(1, 2);
  scene.dispose();
});

test.each([[12, 1, 5], [12, 2, 8], [42, 1, 5]])('Gaze opens on a drop %i frames into the blink, moving to phrase %i', (frames, phrase, expectedSides) => {
  const { play, inputAt, scene } = open(createGaze);
  const lids = inputAt(0.6);
  const sides = inputAt(6);
  play(0);
  play(1, 0, frames);
  expect(sides.value).toBe(frames < 33 ? 6 : 5);
  const closed = lids.value;
  expect(closed).toBeLessThan(0.2);
  play(phrase, 1);
  expect(lids.value).toBeGreaterThan(closed);
  expect(lids.value).toBeLessThan(0.4);
  expect(sides.value).toBe(expectedSides);
  play(phrase, 0.9, 12);
  expect(lids.value).toBeGreaterThan(0.6);
  play(phrase, 0, 60);
  expect(sides.value).toBe(expectedSides);
  scene.dispose();
});
