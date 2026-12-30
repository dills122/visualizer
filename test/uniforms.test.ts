import { describe, expect, test } from 'vitest';
import { DataUtils } from 'three/webgpu';
import { Analyzer } from '../src/audio/analyzer';
import { MusicTracker } from '../src/music/tracker';
import type { Node } from '../src/render/tsl';
import { MusicUniforms } from '../src/render/uniforms';
import { RATE, sine } from './signals';

const state = () => ({ ...new MusicTracker({ reducedMotion: false }).update(0, 0), dt: 1 / 60 });

/** Inspect the texel the shader actually addresses, including its horizontal sample position. */
function texel(sample: Node, row: number): number[] {
  const { width, height, data } = sample.node.value.image;
  const x = sample.node.uvNode.nodes[0].value * width - 0.5;
  expect(Number.isInteger(x)).toBe(true); // linear filtering must not mix bass and melody
  const start = ((row % height) * width + x) * 4;
  return Array.from(data.subarray(start, start + 4) as Uint16Array, DataUtils.fromHalfFloat);
}

describe('traveling bass', () => {
  test.each([45, 80, 120, 400])('a steady %i Hz tone at equal gain', (hz) => {
    const u = new MusicUniforms();
    const music = state();
    const frames = new Analyzer(RATE).push(sine(hz, 0.5));
    for (const frame of frames.slice(-15)) u.update({ ...music, spectrum: frame.spectrum });
    const [pulse] = texel(u.bassSoftly(0), 15);
    if (hz === 400) expect(pulse).toBeLessThan(0.01);
    else expect(pulse).toBeGreaterThan(0.8);
  });

  test('the pulse rises and falls over a quarter second without disturbing either tune across the wrap', () => {
    const u = new MusicUniforms();
    const music = { ...state(), lead: 0.25, pitch: 0.75 };
    for (let i = 0; i < 245; i++) u.update(music);
    music.spectrum.fill(1, 0, 16);
    for (let i = 0; i < 15; i++) u.update(music);
    music.spectrum.fill(0);
    for (let i = 0; i < 15; i++) u.update(music);
    for (let row = 245; row <= 275; row++) {
      const [pulse] = texel(u.bassSoftly(0), row);
      expect(pulse).toBeCloseTo(1 - Math.abs(row - 260) / 15, 3);
      expect(texel(u.sung(0), row).slice(0, 2)).toEqual([0.25, 0.75]);
      expect(texel(u.sungSmoothly(0), row).slice(2)).toEqual([0.25, 0.75]);
    }
  });
});

describe('less motion', () => {
  test('is there from the start for those who want it', () => {
    expect(new MusicUniforms(true).motion.value).toBeLessThan(0.5);
    expect(new MusicUniforms().motion.value).toBe(1);
  });

  test('comes and goes gently when the wish changes, so that nothing on show jumps', () => {
    const u = new MusicUniforms();
    for (const wanted of [true, false]) {
      u.reducedMotion = wanted;
      let last = u.motion.value;
      for (let i = 0; i < 180; i++) {
        u.update(state());
        expect(Math.abs(u.motion.value - last)).toBeLessThan(0.03);
        last = u.motion.value;
      }
      expect(last).toBeCloseTo(wanted ? 0.45 : 1, 2);
    }
  });
});
