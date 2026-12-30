import { describe, expect, test } from 'vitest';
import { GROUPS, Kit, PATTERNS, Pipe, loudness, nextPattern, sharesOfVoice, type Heard } from '../src/scenes/patterns';

const heard = (over: Partial<Heard> = {}): Heard => {
  const wave = Float32Array.from({ length: 256 }, (_, i) => Math.sin(i * 0.2) * 0.5);
  return {
    time: 3.3, dt: 1 / 60, aspect: 16 / 9, groups: new Array(GROUPS).fill(0.5), spectrum: new Float32Array(64).fill(0.5), voice: new Array(GROUPS).fill(0),
    waves: [wave, wave, wave], levels: new Array(48).fill(0.6), sings: 0, height: 0, struck: 0, kick: 0, kickAge: 1, bass: 0.5, high: 0.4, jolt: 0, intensity: 0.7, grown: 1, calm: 1, ...over,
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
    const loud = heard({ spectrum: new Float32Array(64).fill(1), groups: new Array(GROUPS).fill(1), voice: [0, 0, 1, 0.4, 0, 0], sings: 1, height: 1, struck: 1, bass: 1, high: 1, jolt: -1, intensity: 1 });
    const still = heard({ spectrum: new Float32Array(64), groups: new Array(GROUPS).fill(0), waves: [0, 1, 2].map(() => new Float32Array(256)), levels: new Array(48).fill(0), bass: 0, high: 0, intensity: 0, dt: 0 });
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

describe('Platter accents', () => {
  test('the spiral visibly swells from quiet sound to a full spectrum', () => {
    const low = areas(draw(0, heard({ spectrum: new Float32Array(64) })));
    const high = areas(draw(0, heard({ spectrum: new Float32Array(64).fill(1) })));
    expect(high.all).toBeGreaterThan(low.all * 1.5);
  });

  test('snares lift only the peak markers, without adding lights or moving the bars', () => {
    const rest = draw(0, heard()).solid;
    for (const jolt of [-1, 1]) {
      const hit = draw(0, heard({ jolt })).solid;
      expect(hit.count).toBe(rest.count);
      let moved = 0;
      for (let i = 0; i < rest.count * 3 * Kit.STRIDE; i += Kit.STRIDE) {
        const distance = Math.hypot(...[0, 1, 2].map((k) => hit.numbers[i + k] - rest.numbers[i + k]));
        if (distance === 0) continue;
        expect(rest.numbers[i + 3]).toBeCloseTo(1.14);
        expect(distance).toBeLessThan(0.025);
        expect(hit.numbers[i + 5]).toBe(rest.numbers[i + 5]);
        moved++;
      }
      expect(moved).toBeGreaterThan(0);
    }
  });

  test('the pitch crest travels out along the spiral', () => {
    const radius = (height: number) => {
      // Look straight down so perspective cannot shift the apparent radius.
      const { count, numbers } = draw(0, heard({ height, sings: 1, calm: 0 })).solid;
      let r = 0, v = 0;
      for (let i = 0; i < count * 3 * Kit.STRIDE; i += Kit.STRIDE) {
        r += Math.hypot(numbers[i], numbers[i + 1]) * numbers[i + 6];
        v += numbers[i + 6];
      }
      return r / v;
    };
    expect(radius(0.9) - radius(-0.9)).toBeGreaterThan(0.065);
  });

  test('peak lights hang briefly above a falling bar and settle back', () => {
    const kit = new Kit();
    const meter = PATTERNS[0].make();
    const frame = (volume: number) => {
      kit.begin();
      meter(kit, heard({ spectrum: new Float32Array(64).fill(volume) }));
      const { count, numbers } = kit.solid;
      let total = 0;
      for (let i = 0; i < count * 3 * Kit.STRIDE; i += 6 * Kit.STRIDE) {
        if (numbers[i + 3] > 1.1) total += Math.hypot(numbers[i], numbers[i + 1]);
      }
      return { total, count };
    };
    for (let i = 0; i < 20; i++) frame(1);
    const up = frame(1);
    for (let i = 0; i < 5; i++) frame(0);
    const falling = frame(0);
    expect(falling.count).toBeLessThan(up.count);
    expect(falling.total).toBeCloseTo(up.total);
    for (let i = 0; i < 40; i++) frame(0);
    expect(frame(0).total).toBeLessThan(up.total);
  });

  test('the meter rises toward the camera and settles, with less travel in reduced motion', () => {
    const kit = new Kit();
    const lift = (calm: number) => {
      const meter = PATTERNS[0].make();
      // Depth across a single wall isolates the rise from the overall tilt of the coil.
      const wall = (level: number, frames: number) => {
        const h = heard({ spectrum: new Float32Array(64).fill(level), calm });
        for (let i = 0; i < frames; i++) {
          kit.begin();
          meter(kit, h);
        }
        const { numbers, count } = kit.solid;
        let deepest = 0;
        for (let i = 0; i < count * 3 * Kit.STRIDE; i += 3 * Kit.STRIDE) {
          const z = [0, 1, 2].map((c) => numbers[i + c * Kit.STRIDE + 2]);
          deepest = Math.max(deepest, Math.max(...z) - Math.min(...z));
        }
        return deepest;
      };
      const rest = wall(0, 24);
      const high = wall(1, 20);
      expect(wall(0, 60)).toBeCloseTo(rest, 3);
      return high - rest;
    };
    const rise = lift(1);
    expect(rise).toBeGreaterThan(0.01);
    expect(lift(0.25)).toBeLessThan(rise * 0.6);
  });

  test('the display has room for both sets of facets while patterns change', () => {
    const kit = new Kit();
    const h = heard({ kickAge: 0.2, kick: 1, struck: 1, sings: 1, voice: [0, 0.1, 1, 0.5, 0, 0] });
    for (const previous of PATTERNS) {
      for (const current of PATTERNS) {
        if (previous === current) continue;
        kit.begin();
        previous.make()(kit, { ...h, grown: 0.54 });
        current.make()(kit, h);
        expect(kit.solid.full || kit.clear.full, previous.name + ' to ' + current.name).toBe(false);
      }
    }
  });

  test('the tunnel leaves the centre clear until its outer rings have appeared', () => {
    const n = PATTERNS.findIndex((p) => p.name === 'nested');
    const entering = draw(n, heard({ grown: 0.28 })).solid;
    const open = draw(n, heard()).solid;
    expect(entering.count).toBeGreaterThan(0);
    expect(entering.count).toBeLessThan(open.count);
    const aperture = (list: typeof open) => {
      let radius = Infinity;
      for (let i = 0; i < list.count * 3 * Kit.STRIDE; i += Kit.STRIDE) {
        radius = Math.min(radius, Math.hypot(list.numbers[i], list.numbers[i + 1]));
      }
      return radius;
    };
    expect(aperture(entering)).toBeGreaterThan(0.2);
    expect(aperture(open)).toBeLessThan(0.1);
  });

  test('the raised diamonds have visible side faces even without a lead or kick', () => {
    const n = PATTERNS.findIndex((p) => p.name === 'scales');
    const { count, numbers } = draw(n, heard({ time: 0 })).solid;
    let raised = 0;
    for (let i = 0; i < count * 3 * Kit.STRIDE; i += 3 * Kit.STRIDE) {
      const z = [0, 1, 2].map((j) => numbers[i + j * Kit.STRIDE + 2]);
      if (Math.max(...z) - Math.min(...z) > 0.02) raised++;
    }
    expect(raised).toBeGreaterThanOrEqual(64);
  });

  test.each(['squares', 'scales', 'nested'])('%s sends a kick through the pattern, then clears it', (name) => {
    const n = PATTERNS.findIndex((p) => p.name === name);
    const base = areas(draw(n, heard())).all;
    const strike = (kickAge: number) => areas(draw(n, heard({ kick: 1, kickAge }))).all;
    expect(strike(0.18)).toBeGreaterThan(base);
    expect(strike(0.48)).toBeCloseTo(base);
  });

  test('the singing row of diamonds moves up with the pitch', () => {
    const n = PATTERNS.findIndex((p) => p.name === 'scales');
    const centre = (height: number) => {
      const { count, numbers } = draw(n, heard({ sings: 1, height })).solid;
      let y = 0, weight = 0;
      for (let i = 0; i < count * 3 * Kit.STRIDE; i += Kit.STRIDE) {
        y += numbers[i + 1] * numbers[i + 6];
        weight += numbers[i + 6];
      }
      return y / weight;
    };
    expect(centre(-0.8)).toBeLessThan(-0.2);
    expect(centre(0.8)).toBeGreaterThan(0.2);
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

  test('every pitch belongs to a single group, from the deepest to the highest', () => {
    const spectrum = new Float32Array(64);
    let previous = 0;
    for (let i = 0; i < spectrum.length; i++) {
      spectrum[i] = 1;
      const groups = loudness(spectrum);
      spectrum[i] = 0;
      const group = groups.findIndex((level) => level > 0);
      expect(groups.filter((level) => level > 0)).toHaveLength(1);
      expect([previous, previous + 1]).toContain(group);
      previous = group;
    }
    expect(previous).toBe(GROUPS - 1);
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
