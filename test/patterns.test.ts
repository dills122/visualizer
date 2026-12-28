import { describe, expect, test } from 'vitest';
import { GROUPS, Kit, PATTERNS, Pipe, loudness, nextPattern, sharesOfVoice, type Heard } from '../src/scenes/patterns';

const heard = (over: Partial<Heard> = {}): Heard => {
  const wave = Float32Array.from({ length: 256 }, (_, i) => Math.sin(i * 0.2) * 0.5);
  return {
    time: 3.3, dt: 1 / 60, aspect: 16 / 9, groups: new Array(GROUPS).fill(0.5), voice: new Array(GROUPS).fill(0),
    waves: [wave, wave, wave], levels: new Array(48).fill(0.6), sings: 0, height: 0, struck: 0, bass: 0.5, high: 0.4, jolt: 0, intensity: 0.7, grown: 1, calm: 1, ...over,
  };
};
const draw = (n: number, h: Heard): Kit => {
  const kit = new Kit();
  PATTERNS[n].make()(kit, h);
  return kit;
};
/** Everything a pattern draws, as the area it covers and how much of that is the singer's. */
const areas = (kit: Kit): { all: number; sung: number } => {
  let [all, sung] = [0, 0];
  for (const list of [kit.solid, kit.clear]) {
    for (let i = 0; i < list.count; i++) {
      const at = (corner: number, k: number) => list.numbers[(i * 3 + corner) * Kit.STRIDE + k];
      const area = Math.abs((at(1, 0) - at(0, 0)) * (at(2, 1) - at(0, 1)) - (at(2, 0) - at(0, 0)) * (at(1, 1) - at(0, 1))) / 2;
      all += area;
      sung += area * at(0, 6);
    }
  }
  return { all, sung };
};

describe.each(PATTERNS.map((p, n) => ({ name: p.name, n })))('the pattern $name', ({ n }) => {
  test('draws something, and only numbers, whatever plays', () => {
    const loud = heard({ groups: new Array(GROUPS).fill(1), voice: [0, 0, 1, 0.4, 0, 0], sings: 1, height: 1, struck: 1, bass: 1, high: 1, jolt: -1, intensity: 1 });
    const still = heard({ groups: new Array(GROUPS).fill(0), waves: [0, 1, 2].map(() => new Float32Array(256)), levels: new Array(48).fill(0), bass: 0, high: 0, intensity: 0, dt: 0 });
    for (const h of [heard(), loud, still, heard({ grown: 0 }), heard({ aspect: 0.5 })]) {
      const kit = draw(n, h);
      for (const list of [kit.solid, kit.clear]) {
        expect(list.full).toBe(false);
        expect(list.numbers.subarray(0, list.count * 3 * Kit.STRIDE).every(Number.isFinite)).toBe(true);
      }
      if (h.grown > 0) expect(kit.solid.count + kit.clear.count).toBeGreaterThan(5);
    }
  });

  test('gives whoever sings a large part of the picture, at once', () => {
    const before = areas(draw(n, heard()));
    const after = areas(draw(n, heard({ voice: [0, 0.1, 1, 0.1, 0, 0], sings: 1, height: -0.1, struck: 1 })));
    expect(before.sung).toBe(0);
    expect(after.sung).toBeGreaterThan(0.03);
  });
});

describe('the pipe', () => {
  test('turns only at right angles, goes nowhere twice, and stays in view', () => {
    const pipe = new Pipe();
    for (let round = 0; round < 40; round++) {
      pipe.begin(round);
      for (let i = 0; i < 60; i++) pipe.grow(0.3, 0.2);
      const seen = new Set(pipe.joints.map((j) => j.at.join()));
      expect(seen.size).toBe(pipe.joints.length);
      for (let i = 1; i < pipe.joints.length; i++) {
        const step = pipe.joints[i].at.map((v, k) => Math.abs(v - pipe.joints[i - 1].at[k]));
        expect(step.filter((v) => v > 0)).toEqual([1]);
        expect(Math.max(...pipe.joints[i].at.map(Math.abs))).toBeLessThanOrEqual(5);
      }
      expect(pipe.joints.length).toBeGreaterThan(5);
    }
  });
});

describe('choosing', () => {
  test('shows every pattern, and none twice in a row', () => {
    const shown = [0];
    for (let i = 0; i < PATTERNS.length * 12; i++) shown.push(nextPattern(shown[shown.length - 1], i));
    expect(new Set(shown).size).toBe(PATTERNS.length);
    for (let i = 1; i < shown.length; i++) expect(shown[i]).not.toBe(shown[i - 1]);
  });

  test('the voice belongs to the group of pitches it lies in', () => {
    const best = (height: number) => { const s = sharesOfVoice(height, 1); return s.indexOf(Math.max(...s)); };
    expect(best(-1)).toBe(0);
    expect(best(1)).toBe(GROUPS - 1);
    expect(Math.max(...sharesOfVoice(0.3, 0))).toBe(0);
  });

  test('groups of pitches go from deep to high', () => {
    const spectrum = new Float32Array(64);
    spectrum[4] = 1;
    const low = loudness(spectrum);
    expect(low.indexOf(Math.max(...low))).toBe(0);
    spectrum[4] = 0;
    spectrum[58] = 1;
    const high = loudness(spectrum);
    expect(high.indexOf(Math.max(...high))).toBe(GROUPS - 1);
  });
});
