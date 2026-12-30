import { describe, expect, test } from 'vitest';
import { SPECTRUM_BINS, TONES, TONE_PARTS } from '../src/audio/types';
import { MusicTracker, type MusicState } from '../src/music/tracker';
import { FORMS, formAt } from '../src/scenes/figures';
import { ACROSS, MOMENTS, Net, RATE, SPAN, standsAt } from '../src/scenes/net';

const pitchOf = (hz: number) => Math.log(hz / 30) / Math.log(16000 / 30);
const quiet = (): MusicState => ({ ...new MusicTracker({ reducedMotion: false }).update(0, 0), dt: 1 / 60, intensity: 1 });
/** Notes at these frequencies, each at a place between the speakers. */
function sounds(...notes: [hz: number, place?: number][]): Pick<MusicState, 'spectrum' | 'tones'> {
  const spectrum = new Float32Array(SPECTRUM_BINS);
  const tones = new Float32Array(TONES * TONE_PARTS);
  notes.forEach(([hz, place = 0], i) => {
    const at = pitchOf(hz) * (SPECTRUM_BINS - 1);
    for (let b = 0; b < SPECTRUM_BINS; b++) spectrum[b] = Math.max(spectrum[b], Math.exp(-(((b - at) / 1.2) ** 2)));
    tones.set([pitchOf(hz), 1, place, 0], i * TONE_PARTS);
  });
  return { spectrum, tones };
}
function hear(net: Net, m: Partial<MusicState>, seconds: number, dt = 1 / 60) {
  const state = { ...quiet(), ...m, dt };
  for (let i = Math.round(seconds / dt); i > 0; i--) net.update(state);
}
const wide = Array.from({ length: 41 }, (_, i) => i / 20 - 1);
/** Where on one half the net is highest. */
const top = (net: Net, side: -1 | 1, age = 0) =>
  Array.from({ length: 200 }, (_, i) => (side * i) / 199).reduce((best, s) => (net.at(s, age).height > net.at(best, age).height ? s : best), 0);

describe('the net', () => {
  test('sending only changed rows reproduces the whole net, including across wraps', () => {
    const copy = new Float32Array(ACROSS * MOMENTS * 2);
    let sent = 0;
    const net = new Net((rows, start) => {
      copy.set(rows.subarray(start, start + ACROSS * 2), start);
      sent++;
    });
    const m = { ...quiet(), ...sounds([440]) };
    for (const dt of [0, 1 / 60, 1 / 24, (MOMENTS - 3) / RATE, 0.1, 1 / 30]) {
      sent = 0;
      net.update({ ...m, dt });
      expect(copy).toEqual(net.rows);
      expect(sent).toBeLessThanOrEqual(1 + Math.ceil(dt * RATE));
    }
  });

  test('is flat in silence', () => {
    const net = new Net();
    hear(net, {}, 2);
    for (const s of wide) for (const age of [0, 1, 3]) expect(net.at(s, age).height).toBeCloseTo(0, 5);
  });

  test('has low notes in the middle and high ones at both edges', () => {
    const [low, high] = [new Net(), new Net()];
    hear(low, sounds([60]), 1);
    hear(high, sounds([6000]), 1);
    expect(Math.abs(top(low, 1))).toBeLessThan(0.35);
    expect(top(high, 1)).toBeGreaterThan(0.75);
    expect(top(high, -1)).toBeLessThan(-0.75);
  });

  test('is the same on both sides when all the sound comes from the middle', () => {
    const net = new Net();
    hear(net, sounds([200], [2000]), 1);
    for (const s of wide) expect(net.at(s, 0).height).toBeCloseTo(net.at(-s, 0).height, 5);
  });

  test('rises on the side that a sound comes from', () => {
    const net = new Net();
    hear(net, sounds([300, -0.4], [3000, 0.4]), 6);
    const [guitar, bell] = [standsAt(pitchOf(300)), standsAt(pitchOf(3000))];
    expect(net.at(-guitar, 0).height).toBeGreaterThan(net.at(guitar, 0).height * 1.8);
    expect(net.at(bell, 0).height).toBeGreaterThan(net.at(-bell, 0).height * 1.8);
  });

  test('has no step where the two sides meet', () => {
    const net = new Net();
    hear(net, sounds([40, -0.5], [900, 0.5]), 6);
    expect(Math.abs(net.at(0.02, 0).height - net.at(-0.02, 0).height)).toBeLessThan(0.05);
  });

  test('gives the singer a ridge on either side, further out for a higher note, above everything else', () => {
    const band = sounds([80], [400], [3000]);
    const places = [0.2, 0.45, 0.7].map((pitch) => {
      const net = new Net();
      hear(net, { ...band, lead: 0.9, pitch }, 1);
      const [left, right] = [top(net, -1), top(net, 1)];
      expect(right).toBeCloseTo(-left, 1);
      expect(net.at(right, 0).sung).toBeGreaterThan(0.8);
      expect(net.at(right, 0).height).toBeGreaterThan(0.5);
      return right;
    });
    expect(places[1] - places[0]).toBeGreaterThan(0.08);
    expect(places[2] - places[1]).toBeGreaterThan(0.08);
  });

  test('throws the ridge up when a note begins', () => {
    const singing = { lead: 0.8, pitch: 0.5 };
    const net = new Net();
    hear(net, singing, 1);
    const before = net.at(top(net, 1), 0).height;
    hear(net, { ...singing, note: 1 }, 1 / 30);
    hear(net, { ...singing, note: 0.9 }, 1 / 15);
    expect(net.at(top(net, 1), 0).height).toBeGreaterThan(before + 0.08);
  });

  test.each([24, 60, 144])('carries a sound back at the same speed at %d frames a second', (fps) => {
    const net = new Net();
    hear(net, {}, 1, 1 / fps);
    hear(net, sounds([200]), 0.25, 1 / fps);
    hear(net, {}, 1.5, 1 / fps);
    const s = standsAt(pitchOf(200));
    const ages = Array.from({ length: 300 }, (_, i) => (i / 300) * SPAN);
    const loudest = ages.reduce((best, age) => (net.at(s, age).height > net.at(s, best).height ? age : best), 0);
    expect(loudest).toBeGreaterThan(1.4);
    expect(loudest).toBeLessThan(1.85);
  });

  test('moves smoothly, without a jump when a row is full', () => {
    const net = new Net();
    hear(net, sounds([200]), 1);
    const s = standsAt(pitchOf(200));
    let before = net.at(s, 0.5).height;
    for (let i = 0; i < 120; i++) {
      hear(net, {}, 1 / 60);
      const now = net.at(s, 0.5).height;
      expect(Math.abs(now - before)).toBeLessThan(0.3);
      before = now;
    }
  });

  test('remembers for as long as it is seen, and keeps within bounds', () => {
    expect((MOMENTS - 2) / RATE).toBeGreaterThan(SPAN);
    const net = new Net();
    const loud = { spectrum: new Float32Array(SPECTRUM_BINS).fill(1), tones: new Float32Array(TONES * TONE_PARTS).fill(1), lead: 1, note: 1, drop: 1 };
    hear(net, loud, 5);
    expect(net.rows).toHaveLength(ACROSS * MOMENTS * 2);
    for (const v of net.rows) expect(v >= 0 && v <= 1).toBe(true);
  });
});

describe('the forms of Scope', () => {
  test('come up one after another, each of them once', () => {
    const seen = FORMS.map((_, phrase) => formAt(phrase));
    expect(new Set(seen).size).toBe(FORMS.length);
    expect(formAt(FORMS.length)).toBe(formAt(0));
    expect(FORMS[formAt(-1)]).toBeDefined();
  });

  test('let nets fold into each other, and never keep one kind for long', () => {
    const nets = FORMS.map((_, phrase) => FORMS[formAt(phrase)].net ? 'n' : 'l').join('');
    expect(nets).toContain('nn');
    expect(nets + nets).not.toMatch(/nnnn|llll/);
  });
});
