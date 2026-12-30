import { expect, test, vi } from 'vitest';
import { Vector4, type WebGPURenderer } from 'three/webgpu';
import { MusicTracker, type MusicState } from '../src/music/tracker';
import { MusicUniforms } from '../src/render/uniforms';
import { createBulb } from '../src/scenes/bulb';
import { createSand } from '../src/scenes/sand';
import { Puppet, type Cue } from '../src/scenes/puppet';

// Observe the actual values sent to the renderer, before the ray march and the grain simulation.
const state = vi.hoisted(() => ({
  waves: [] as Vector4[],
  bulb: null as ReturnType<typeof import('../src/scenes/mandelbulb').mandelbulb> | null,
}));
vi.mock('../src/scenes/mandelbulb', async (load) => {
  const { mandelbulb } = await load<typeof import('../src/scenes/mandelbulb')>();
  return { mandelbulb: (...args: Parameters<typeof mandelbulb>) => state.bulb = mandelbulb(...args) };
});
vi.mock('../src/render/tsl', async (load) => {
  const real = await load<typeof import('../src/render/tsl')>();
  return { ...real, uniform: (...args: unknown[]) => {
    const value = args[0];
    if (value instanceof Vector4 && value.x === 0 && value.y === 0) state.waves.push(value);
    return real.uniform(...args);
  } };
});

const renderer = { render() {}, setRenderTarget() {}, compute() {}, autoClear: true } as unknown as WebGPURenderer;
const music: MusicState = {
  ...new MusicTracker({ reducedMotion: false }).update(0, 0),
  dt: 1 / 60, level: 0.7, intensity: 0.8, bass: 0.8,
};

test('Sand changes the balance of a single pattern at equal loudness, keeping the standing waves in place', () => {
  const weights = (bass: number, mid: number, high: number, calm = 1) => {
    const uniforms = new MusicUniforms();
    uniforms.motion.value = calm;
    state.waves.length = 0;
    const scene = createSand({ uniforms, quality: 'low' });
    scene.resize(640, 360);
    for (let i = 0; i < 60; i++) scene.update({ ...music, bass, mid, high }, renderer);
    const modes = state.waves.filter(v => v.z !== 0);
    scene.dispose();
    return modes;
  };
  const even = weights(0.5, 0.5, 0.5);
  expect(even.map(v => v.z)).toEqual([0.5, 0.5, -0.5, -0.5]);
  const low = weights(1, 0, 0);
  const mid = weights(0, 1, 0);
  const high = weights(0, 0, 1);
  const reduced = weights(1, 0, 0, 0.45);
  for (const modes of [low, mid, high, reduced]) {
    expect(modes.map(v => [v.x, v.y, v.w])).toEqual(even.map(v => [v.x, v.y, v.w]));
    expect(modes.every(v => Math.abs(v.z) > 0.2 && Math.abs(v.z) < 0.8)).toBe(true);
  }
  expect(low[0].z + low[1].z).toBeLessThan(high[0].z + high[1].z - 0.2);
  expect(mid[0].z).toBeGreaterThan(mid[1].z + 0.1);
  expect(Math.abs(reduced[0].z - 0.5)).toBeLessThan(Math.abs(low[0].z - 0.5));
});

test('Bulb gives the belt a short kick over sustained bass without moving the camera or changing the orbit', () => {
  const play = (kick: number, calm = 1) => {
    const uniforms = new MusicUniforms();
    uniforms.motion.value = calm;
    const scene = createBulb({ uniforms, quality: 'low' });
    scene.resize(640, 360);
    const { eye, power, swell, room } = state.bulb!;
    scene.update({ ...music, kick }, renderer);
    const hit = { eye: eye.value.toArray(), power: power.value, swell: swell.value, room: room.value };
    for (let i = 1; i < 30; i++) scene.update({ ...music, kick: kick * Math.exp(-i * music.dt / 0.16) }, renderer);
    scene.dispose();
    return { hit, tail: swell.value };
  };
  const { hit, tail } = play(1);
  const steady = play(0).hit;
  expect(hit.swell).toBeGreaterThan(steady.swell + 0.02);
  expect(hit.swell).toBeLessThan(0.08);
  expect(hit.room).toBeCloseTo((1 + hit.swell) ** 2);
  expect(hit.eye).toEqual(steady.eye);
  expect(hit.power).toBe(steady.power);
  expect(play(0.5).hit.swell).toBeLessThan(hit.swell);
  expect(play(1, 0.45).hit.swell).toBeCloseTo(0.45 * hit.swell);
  expect(tail).toBeLessThan(0.002);
});

test('Marionette carries the strength of a single hit through the clap and alternating footwork', () => {
  const gesture = (strength: number, calm = 1) => {
    const puppet = new Puppet(3);
    const cue: Cue = { ...music, kick: 0, clap: 0, sings: 0, struck: 0, height: 0, dropped: false, move: 0, calm };
    for (let i = 0; i < 60; i++) puppet.update(cue);
    const result = [];
    for (let beat = 0; beat < 2; beat++) {
      let gap = Infinity;
      let foot = 0;
      let hip = 1;
      for (let i = 0; i < 30; i++) {
        puppet.update(i === 0 ? { ...cue, kick: strength, clap: strength } : cue);
        gap = Math.min(gap, Math.abs(puppet.hands[0][0] - puppet.hands[1][0]));
        hip = Math.min(hip, puppet.hip[1]);
        foot = Math.max(foot, puppet.feet[1 - beat][1]);
      }
      result.push({ gap, foot, hip });
    }
    return result;
  };
  const soft = gesture(0.5);
  const loud = gesture(1);
  const reduced = gesture(1, 0.45);
  for (let i = 0; i < 2; i++) {
    expect(soft[i].gap).toBeGreaterThan(loud[i].gap + 0.02);
    expect(soft[i].hip).toBeGreaterThan(loud[i].hip + 0.003);
    expect(soft[i].foot).toBeGreaterThan(0.003);
    expect(soft[i].foot).toBeLessThan(loud[i].foot - 0.004);
    expect(reduced[i].foot).toBeLessThan(loud[i].foot);
    expect(reduced[i].gap).toBeGreaterThan(loud[i].gap);
  }
});
