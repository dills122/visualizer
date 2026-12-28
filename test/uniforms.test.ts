import { describe, expect, test } from 'vitest';
import { MusicTracker } from '../src/music/tracker';
import { MusicUniforms } from '../src/render/uniforms';

const state = () => ({ ...new MusicTracker({ reducedMotion: false }).update(0, 0), dt: 1 / 60 });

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
