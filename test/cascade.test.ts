import type { Object3D, WebGPURenderer } from 'three/webgpu';
import { expect, test } from 'vitest';
import { MusicTracker } from '../src/music/tracker';
import { MusicUniforms } from '../src/render/uniforms';
import { createCascade } from '../src/scenes/cascade';

test('Cascade rehearses the first drop without firing the geyser during quiet playback', () => {
  const scene = createCascade({ uniforms: new MusicUniforms(), quality: 'low' });
  scene.resize(640, 360);
  const music = new MusicTracker({ reducedMotion: false }).update(0, 1 / 60);
  const frame = (drop: number, phase?: 'rehearsal') => {
    const compute = new Set<unknown>();
    const visible = new Set<Object3D>();
    const renderer = {
      autoClear: true,
      setRenderTarget() {},
      compute(node: unknown) { compute.add(node); },
      render(graph: Object3D) {
        for (const child of graph.children) if (child.visible) visible.add(child);
      },
    } as unknown as WebGPURenderer;
    scene.update({ ...music, drop }, renderer, undefined, phase);
    return { compute, visible };
  };

  try {
    const prepared = frame(0, 'rehearsal');
    scene.restart?.();
    const quiet = frame(0);
    const hit = frame(1);
    expect(hit.compute.size).toBeGreaterThan(quiet.compute.size);
    expect(hit.visible.size).toBeGreaterThan(quiet.visible.size);
    expect(prepared.compute).toEqual(hit.compute);
    expect(prepared.visible).toEqual(hit.visible);
  } finally {
    scene.dispose();
  }
});
