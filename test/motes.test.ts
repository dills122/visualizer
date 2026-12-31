import { describe, expect, test } from 'vitest';
import { Constellation, LAYERS, Moods, POLES, STYLES, Wardrobe } from '../src/scenes/motes';

const music = (over: object = {}) => ({
  dt: 1 / 60, spectrum: new Float32Array(64), lead: 0, pitch: 0.47, drop: 0, kick: 0, beatPulse: 0, intensity: 0.6, phrase: 0, flow: 0, snare: 0, ...over,
});
const loudness = (c: Constellation) => Array.from({ length: c.count }, (_, i) => c.state[i * 4 + 3]);
const run = (c: Constellation, seconds: number, over: object = {}) => {
  for (let i = 0; i < seconds * 60; i++) c.step(music(over), 1 / 60);
};

describe('the motes', () => {
  test.each([260, 420])('every frequency has motes at a count of %i', (count) => {
    const c = new Constellation(count);
    for (let bin = 0; bin < 64; bin++) {
      const spectrum = new Float32Array(64);
      spectrum[bin] = 1;
      c.state.fill(0);
      c.step(music({ spectrum }), 0);
      const awake = loudness(c).filter((l) => l > 0).length;
      expect(awake).toBeGreaterThan(0);
      expect(awake).toBeLessThan(10);
    }
  });

  test('the active magnets share all frequencies, including the seven in dust', () => {
    for (let poles = 3; poles <= POLES; poles++) {
      for (let bin = 0; bin < 64; bin++) {
        const c = new Constellation(1);
        c.poles = poles;
        const spectrum = new Float32Array(64);
        spectrum[bin] = 1;
        c.step(music({ spectrum }), 0);
        const heard = c.magnets.slice(0, poles).map((p) => p[3]);
        expect(heard.filter((x) => x > 0)).toHaveLength(1);
        if (bin === 0) expect(heard[0]).toBeGreaterThan(0);
        if (bin === 63) expect(heard.at(-1)).toBeGreaterThan(0);
      }
    }
  });

  test('each listen to one pitch, so a chord wakes a few and leaves the rest', () => {
    const c = new Constellation(200);
    const spectrum = new Float32Array(64);
    for (const bin of [6, 20, 34]) spectrum[bin] = 1;
    run(c, 0.5, { spectrum });
    const awake = loudness(c).filter((l) => l > 0.5).length;
    expect(awake).toBeGreaterThan(5);
    expect(awake).toBeLessThan(40);
  });

  test('wake in one family after another as a voice climbs', () => {
    const family = (pitch: number) => {
      const c = new Constellation(200);
      run(c, 0.4, { lead: 0.8, pitch });
      return new Set(loudness(c).flatMap((l, i) => (l > 0.4 ? [i] : [])));
    };
    const [low, high] = [family(0.3), family(0.6)];
    expect(low.size).toBeGreaterThan(15);
    expect(high.size).toBeGreaterThan(15);
    expect([...low].filter((i) => high.has(i))).toEqual([]);
  });

  test('stay in view and stay numbers, whatever happens', () => {
    const c = new Constellation(80);
    for (let i = 0; i < 1500; i++) {
      c.poles = 3 + (i % 5);
      c.step(music({ spectrum: new Float32Array(64).fill(1), drop: i % 200 === 0 ? 1 : 0, kick: 1, lead: 1, pitch: (i % 60) / 60, flow: i / 10 }), 1 / 20);
    }
    for (let i = 0; i < c.count; i++) {
      const far = Math.hypot(c.state[i * 4], c.state[i * 4 + 1], c.state[i * 4 + 2]);
      expect(far).toBeLessThan(8);
    }
  });

  test('hold still while time does', () => {
    const c = new Constellation(20);
    run(c, 1);
    const before = c.state.slice();
    c.step(music(), 0);
    c.state.forEach((v, i) => { if (i % 4 < 3) expect(v).toBeCloseTo(before[i], 5); });
  });
});

describe('the styles', () => {
  test('are one for every phrase, each different from the last', () => {
    const w = new Wardrobe();
    const seen = new Set<string>();
    let last = '';
    for (let phrase = 0; phrase < STYLES.length * 2; phrase++) {
      for (let i = 0; i < 60 * 12; i++) w.step(music({ phrase }));
      expect(w.style.name).not.toBe(last);
      last = w.style.name;
      seen.add(last);
    }
    expect(seen.size).toBe(STYLES.length);
  });

  test('cross over slowly, and the ground slowest of all, since it is large and bright', () => {
    const w = new Wardrobe();
    const paper = STYLES.findIndex((s) => s.name === 'paper');
    w.step(music({ phrase: paper - 1 }));
    for (let i = 0; i < 1200; i++) w.step(music({ phrase: paper - 1 }));
    let steepest = 0;
    let before = w.weight.ground;
    for (let i = 0; i < 60 * 9; i++) {
      w.step(music({ phrase: paper }));
      steepest = Math.max(steepest, (w.weight.ground - before) * 60);
      before = w.weight.ground;
    }
    expect(steepest).toBeLessThan(0.4);
    expect(w.weight.ground).toBeGreaterThan(0.97);
    expect(w.weight.paper).toBeGreaterThan(0.97);
  });

  test('change even in music without a beat, where no phrase ever ends', () => {
    const w = new Wardrobe();
    w.step(music());
    const first = w.style;
    for (let i = 0; i < 60 * 30; i++) w.step(music());
    expect(w.style).not.toBe(first);
  });

  test('do not change twice within a few seconds, as when a drop comes early in a phrase', () => {
    const w = new Wardrobe();
    w.step(music({ phrase: 4 }));
    for (let i = 0; i < 60 * 10; i++) w.step(music({ phrase: 4 }));
    w.step(music({ phrase: 5 }));
    const now = w.style;
    for (let i = 0; i < 60 * 2; i++) w.step(music({ phrase: 5 }));
    w.step(music({ phrase: 6 }));
    expect(w.style).toBe(now);
  });

  test('start as they are meant to look, and not by fading in', () => {
    const w = new Wardrobe();
    w.step(music({ phrase: 2 }));
    for (const layer of LAYERS) expect(w.weight[layer]).toBeCloseTo(w.style.wears[layer] ?? 0);
  });
});

describe('the large decisions', () => {
  test('fall on beats, at most one a second', () => {
    const moods = new Moods();
    const at: number[] = [];
    let before = moods.decisions;
    for (let i = 0; i < 60 * 40; i++) {
      const beat = (i / 60) * 3 % 1;
      moods.step(music({ beatPulse: Math.exp(-beat * 5), kick: Math.exp(-beat * 5) }));
      if (moods.decisions !== before) at.push(i / 60);
      before = moods.decisions;
    }
    expect(at.length).toBeGreaterThan(6);
    at.slice(1).forEach((t, i) => expect(t - at[i]).toBeGreaterThanOrEqual(1));
  });

  test('let time stop now and then, but never for long', () => {
    const moods = new Moods();
    let still = 0;
    let longest = 0;
    let stopped = 0;
    for (let i = 0; i < 60 * 180; i++) {
      moods.step(music({ beatPulse: i % 30 === 0 ? 1 : 0.1, kick: i % 30 === 0 ? 1 : 0 }));
      still = moods.pace < 0.1 ? still + 1 / 60 : 0;
      if (still > 0) stopped += 1 / 60;
      longest = Math.max(longest, still);
    }
    expect(stopped).toBeGreaterThan(2);
    expect(longest).toBeLessThan(3);
  });
});
