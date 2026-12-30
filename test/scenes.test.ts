import type { WebGPURenderer } from 'three/webgpu';
import { describe, expect, test, vi } from 'vitest';
import { MusicTracker, type MusicState } from '../src/music/tracker';
import { afterglow } from '../src/render/feedback';
import { MusicUniforms } from '../src/render/uniforms';
import { SCENES } from '../src/scenes';
import { FACTORIES } from '../src/scenes/factories';

type Input = { value: unknown };
/** Every number that a scene gives its shaders, with the line that made it. */
const inputs = vi.hoisted(() => new Map<Input, string>());
vi.mock('../src/render/tsl', async (load) => {
  const real = await load<typeof import('../src/render/tsl')>();
  return { ...real, uniform: (...args: unknown[]) => {
    const input = real.uniform(...args) as Input;
    const line = new Error().stack!.split('\n').find((l) => /src\/(scenes|render)\//.test(l)) ?? '';
    inputs.set(input, line.replace(/.*\/src\//, '').replace(/\)$/, ''));
    return input;
  } };
});

/** Stands in for the graphics card, and draws nothing. */
const nothing = { setRenderTarget() {}, render() {}, compute() {}, autoClear: true } as unknown as WebGPURenderer;

const numbers = (value: unknown): number[] => {
  if (typeof value === 'number') return [value];
  const many = value as { elements?: number[]; toArray?: () => number[] } | null | undefined;
  return many?.elements ? [...many.elements] : many?.toArray?.() ?? [NaN];
};
const music = (over: Partial<MusicState> = {}): MusicState => ({
  ...new MusicTracker({ reducedMotion: false }).update(0, 0),
  level: 0.7, bass: 0.6, mid: 0.5, high: 0.4, intensity: 0.75, bpm: 128, locked: true, ...over,
});
/** The scene, and what its shaders are given. */
function open({ name }: (typeof SCENES)[number]) {
  const make = FACTORIES.get(name)!;
  inputs.clear();
  const uniforms = new MusicUniforms();
  const scene = make({ uniforms, quality: 'low' });
  scene.resize(640, 360);
  const play = (m: MusicState) => {
    uniforms.update({ ...m, dt: Math.min(m.dt, 1 / 20) }); // longer steps would fill in the sound of all that time
    uniforms.clock.now = m.time;
    scene.update(m, nothing);
  };
  return { scene, play, given: () => [...inputs].map(([input, line]) => ({ line, size: Math.max(...numbers(input.value).map(Math.abs)) })) };
}

test.each([['lava', 0.035], ['mercury', 0.085]] as const)('%s fills an empty picture before resuming afterglow', (name, seconds) => {
  const { scene, play } = open(SCENES.find((entry) => entry.name === name)!);
  const m = music({ dt: 1 / 60 });
  play(m);
  play(m);
  const normal = afterglow(m.dt, seconds);
  const weight = [...inputs.keys()].find((input) => input.value === normal);
  expect(weight).toBeDefined();

  scene.resize(641, 360); // Feedback tolerates a one-pixel difference and keeps the picture.
  play(m);
  expect(weight!.value).toBe(normal);
  for (const [width, height] of [[512, 288], [640, 360]]) {
    scene.resize(width, height);
    scene.resize(width, height); // A repeated layout must not cancel the pending refresh.
    play(m);
    expect(weight!.value).toBe(1);
    play(m);
    expect(weight!.value).toBe(normal);
  }
});

describe.each(SCENES)('$name', (entry) => {
  test('gives the graphics card no number that grows with the hours', () => {
    // It keeps seven digits, so the larger a number the coarser its steps, until motion jerks and patterns break up.
    const { play, given } = open(entry);
    const m = music({ dt: 30 });
    const early = new Map<string, number>();
    for (let t = 0; t <= 12 * 3600; t += m.dt) {
      const beats = Math.floor((t * m.bpm) / 60);
      Object.assign(m, { time: t, flow: t * 1.05, beatCount: beats, phrase: Math.floor(beats / 32), phraseBeat: beats % 32, kick: (t / m.dt) % 2 });
      play(m);
      if (t <= 3600) for (const { line, size } of given()) early.set(line, Math.max(size, early.get(line) ?? 0));
      if (t < 11 * 3600) continue;
      // Counts are exact up to sixteen million.
      const grown = given().filter(({ line, size }) => size > 1024 && !Number.isInteger(size) && size > early.get(line)! * 1.1);
      expect(grown, `after ${(t / 3600).toFixed(1)} hours`).toEqual([]);
    }
  });

  test('draws no more for an hour spent out of sight', () => {
    // The music is followed meanwhile, so `flow` has gone on without the scene.
    const { play, given } = open(entry);
    const m = music({ dt: 1 / 60 });
    const largest = (from: number) => {
      const sizes = new Map<number, number>();
      for (let i = 1; i <= 60; i++) {
        play(Object.assign(m, { time: from + i / 60, flow: (from + i / 60) * 1.05 }));
        given().forEach(({ size }, input) => sizes.set(input, Math.max(size, sizes.get(input) ?? 0)));
      }
      return sizes;
    };
    largest(0);
    const before = largest(1);
    const after = largest(3600);
    const lines = given().map(({ line }) => line);
    // Anything else that is larger has only turned round, or counted on.
    expect(lines.filter((_, input) => after.get(input)! > 100 && after.get(input)! > before.get(input)! * 2 && !Number.isInteger(after.get(input)))).toEqual([]);
  });

  test('gives it only numbers, whatever the music does', () => {
    const { play, given } = open(entry);
    const states = [
      music({ dt: 0 }), // two frames at the same moment
      music({ dt: 0, level: 0, bass: 0, mid: 0, high: 0, intensity: 0, locked: false }),
      music({ dt: 1 / 20, drop: 1, kick: 1, flash: 1 }),
      // Back to the start of a song after counting phrases from a drop late in it.
      ...[-1, -2, -3, -9, -10].map((phrase) => music({ dt: 1 / 20, phrase, phraseBeat: 17, beatCount: 5 })),
    ];
    for (const m of states) {
      for (let t = 0; t <= 5; t += m.dt || 1) play(m); // long enough for one pattern to have changed into the next
      expect(given().filter(({ size }) => !Number.isFinite(size)), `at phrase ${m.phrase}`).toEqual([]);
    }
  });
});
