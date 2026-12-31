import type { Vector4, WebGPURenderer } from 'three/webgpu';
import { expect, test, vi } from 'vitest';
import { MusicTracker } from '../src/music/tracker';
import { MusicUniforms } from '../src/render/uniforms';
import { createAlembic } from '../src/scenes/alembic';

// Observe the lengths and strengths sent to the flower shader.
const petals = vi.hoisted(() => [] as Vector4[]);
vi.mock('../src/render/tsl', async (load) => {
  const real = await load<typeof import('../src/render/tsl')>();
  return { ...real, uniform: (...args: unknown[]) => {
    const input = real.uniform(...args);
    const v = input.value;
    if (v?.isVector4 && v.x === 0 && v.y === 0.5 && v.z === 0 && v.w === 0) petals.push(v);
    return input;
  } };
});

test.each([30, 60])('Alembic holds a flower across a sustained lead at %i Hz and listens for new syllables or swells', (fps) => {
  petals.length = 0;
  const scene = createAlembic({ uniforms: new MusicUniforms(), quality: 'low' });
  scene.resize(320, 180);
  const renderer = { render() {}, setRenderTarget() {}, autoClear: true } as unknown as WebGPURenderer;
  const m = { ...new MusicTracker({ reducedMotion: false }).update(0, 0), dt: 1 / fps };
  const play = (seconds: number, lead: number, note = 0) => {
    for (let i = 0; i < fps * seconds; i++) {
      Object.assign(m, { lead, time: m.time + m.dt, note: i === 0 ? note : 0 });
      scene.update(m, renderer);
    }
  };
  const lit = () => petals.filter((v) => v.z > 0.05);
  play(1, 0);
  expect(lit()).toHaveLength(0);
  play(10, 0.55);
  expect(lit()).toHaveLength(1);
  expect(lit()[0].x).toBeLessThan(2);
  play(0.2, 0.55, 1);
  expect(lit()).toHaveLength(2);
  play(4, 0);
  expect(lit()).toHaveLength(0);
  play(0.6, 0.4);
  expect(lit()).toHaveLength(1);
  scene.dispose();
});
