import { expect, test, vi } from 'vitest';
import type { PerspectiveCamera, WebGPURenderer } from 'three/webgpu';
import { MusicTracker } from '../src/music/tracker';
import { MusicUniforms } from '../src/render/uniforms';
import { createFacet } from '../src/scenes/facet';

// Skip the floor tessellation. The camera is still updated and submitted on every frame.
vi.mock('../src/scenes/penrose', async (load) => ({
  ...await load<typeof import('../src/scenes/penrose')>(), blocksIn: () => [],
}));

test.each([30, 60])('Facet banks into a drop without winding up over a long session at %i fps', (fps) => {
  let roll = 0;
  const renderer = {
    setRenderTarget() {},
    render(_: unknown, camera: PerspectiveCamera) {
      if (camera.isPerspectiveCamera) roll = camera.rotation.z;
    },
  } as unknown as WebGPURenderer;
  const scene = createFacet({ uniforms: new MusicUniforms(), quality: 'low' });
  const music = { ...new MusicTracker({ reducedMotion: false }).update(0, 0), dt: 1 / fps, intensity: 0.8 };
  let peak = 0;
  let speed = 0;
  let strongestBank = 0;
  for (let i = 0; i < 240 * fps; i++) {
    const previous = roll;
    music.time = i / fps;
    music.drop = music.time % 13 < 2 ? 1 : 0;
    scene.update(music, renderer);
    peak = Math.max(peak, Math.abs(roll));
    speed = Math.max(speed, Math.abs(roll - previous) * fps);
    if (music.drop) strongestBank = Math.max(strongestBank, roll);
  }
  scene.dispose();
  expect(strongestBank).toBeGreaterThan(0.3); // the tunnel still adds to the gentle sway
  expect(peak).toBeLessThan(0.6);
  expect(speed).toBeLessThan(0.6);
});
