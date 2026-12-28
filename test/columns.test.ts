import { describe, expect, test } from 'vitest';
import { Analyzer } from '../src/audio/analyzer';
import { MusicTracker, type MusicState } from '../src/music/tracker';
import { Bars, OUTLINES, Ridge, TOP, countFor, pitchAt, placeOf, soundsAt } from '../src/scenes/columns';
import { RATE, over, pad, singing } from './signals';

const quiet = (): MusicState => new MusicTracker({ reducedMotion: false }).update(0, 0);
/** Music that sounds at these pitches only, 0..1. */
const heard = (loud: (pitch: number) => number, over: Partial<MusicState> = {}): MusicState => {
  const m = quiet();
  return Object.assign(m, { spectrum: m.spectrum.map((_, i) => loud(i / (m.spectrum.length - 1))), level: 0.7, intensity: 0.7, ...over });
};
const run = (bars: { update(m: MusicState): void }, m: MusicState, seconds: number, fps = 60) => {
  for (let i = 0; i < Math.round(seconds * fps); i++) bars.update({ ...m, dt: 1 / fps });
};

describe('places', () => {
  test('go from the lowest note at one end to the highest at the other, and never back', () => {
    expect(placeOf(0)).toBeCloseTo(0);
    expect(placeOf(1)).toBeCloseTo(1);
    for (let x = 0; x < 1; x += 0.01) expect(placeOf(x + 0.01)).toBeGreaterThan(placeOf(x));
    for (const x of [0, 0.2, 0.5, 0.9, 1]) expect(placeOf(pitchAt(x))).toBeCloseTo(x, 5);
  });

  test('give more than half of the width to where voices are', () => {
    expect(placeOf(soundsAt(1)) - placeOf(soundsAt(0))).toBeGreaterThan(0.55);
  });

  test('put a sung note where it is loudest', () => {
    const song = singing(100, 12);
    const frames = new Analyzer(RATE).push(over(pad(12), song.samples, 12));
    let told = 0;
    let right = 0;
    for (const f of frames) {
      const note = song.notes.find((n) => f.time > n.at + 0.15 && f.time < n.at + n.seconds - 0.05);
      if (!note || f.lead < 0.4) continue;
      told++;
      const at = soundsAt(f.pitch) * (f.spectrum.length - 1);
      const near = f.spectrum.subarray(Math.floor(at) - 1, Math.ceil(at) + 2);
      if (Math.max(...near) > 1.3 * Math.min(...f.spectrum.subarray(Math.floor(at) - 4, Math.ceil(at) + 5))) right++;
    }
    expect(told).toBeGreaterThan(100);
    expect(right / told).toBeGreaterThan(0.8);
  });
});

describe('the number of bars', () => {
  test('is even, and fits narrow windows and wide ones', () => {
    for (const aspect of [0.4, 0.46, 1, 4 / 3, 16 / 9, 21 / 9, 32 / 9]) expect(countFor(aspect) % 2).toBe(0);
    expect(countFor(16 / 9)).toBeGreaterThan(countFor(1));
    expect(countFor(9)).toBe(countFor(99));
  });
});

describe('bars', () => {
  const bass = (p: number) => (p < 0.12 ? 1 : 0);

  test('jump up at once, where the sound is, and sink steadily', () => {
    const bars = new Bars(40);
    bars.update({ ...heard(bass), dt: 1 / 60 });
    expect(bars.level[1]).toBeGreaterThan(0.4);
    expect(bars.level[30]).toBeLessThan(0.05);
    const heights: number[] = [];
    for (let i = 0; i < 12; i++) {
      bars.update({ ...heard(() => 0), dt: 1 / 60 });
      heights.push(bars.level[1]);
    }
    const steps = heights.slice(1).map((h, i) => heights[i] - h);
    for (const s of steps) expect(s).toBeCloseTo(steps[0], 6);
    expect(steps[0]).toBeGreaterThan(0);
  });

  test('leave their caps hanging, which then drop faster and faster', () => {
    const bars = new Bars(40);
    bars.update({ ...heard(bass), dt: 1 / 60 });
    const top = bars.cap[1];
    const at: number[] = [];
    for (let i = 0; i < 90; i++) {
      bars.update({ ...heard(() => 0), dt: 1 / 60 });
      at.push(top - bars.cap[1]);
    }
    expect(at[17], 'still there after 0.3 s').toBeLessThan(top * 0.06);
    expect(at[89], 'down after 1.5 s').toBeGreaterThan(top * 0.95);
    const falling = at.slice(1).map((v, i) => v - at[i]).filter((_, i) => at[i + 1] < top * 0.9);
    falling.slice(1).forEach((v, i) => expect(v).toBeGreaterThan(falling[i]));
  });

  test('move alike on slow and on fast screens', () => {
    const [slow, fast] = [30, 144].map((fps) => {
      const bars = new Bars(40);
      run(bars, heard(bass), 0.1, fps);
      run(bars, heard(() => 0), 0.6, fps);
      return bars;
    });
    expect(slow.cap[1]).toBeCloseTo(fast.cap[1], 1);
    expect(slow.level[1]).toBeCloseTo(fast.level[1], 1);
  });

  test('carry their caps, and stay on the display, whatever the music does', () => {
    const bars = new Bars(40);
    for (let i = 0; i < 900; i++) {
      const m = heard((p) => Math.abs(Math.sin(p * 9 + i * 0.7)), { kick: i % 20 === 0 ? 1 : 0.2, lead: (i % 90) / 90, pitch: (i % 50) / 50, note: i % 30 === 0 ? 1 : 0.1, drop: i % 300 === 0 ? 1 : 0, dt: i % 7 ? 1 / 60 : 1 / 20 });
      bars.update(m);
      for (let c = 0; c < bars.count; c++) {
        expect(bars.cap[c]).toBeGreaterThanOrEqual(bars.level[c]);
        expect(bars.cap[c]).toBeLessThanOrEqual(1);
        expect(bars.level[c]).toBeGreaterThanOrEqual(0);
        expect(bars.level[c]).toBeLessThanOrEqual(TOP);
      }
    }
  });

  test('a kick throws the caps of the low notes up, and barely stirs those of the high ones', () => {
    const [still, kicked] = [0, 1].map((kick) => {
      const bars = new Bars(40);
      run(bars, heard(() => 0.3), 0.5);
      bars.update({ ...heard(() => 0.3, { kick }), dt: 1 / 60 });
      const caps = new Float32Array(40);
      for (let i = 0; i < 12; i++) {
        bars.update({ ...heard(() => 0.3, { kick: kick * 0.5 }), dt: 1 / 60 });
        bars.cap.forEach((v, c) => { caps[c] = Math.max(caps[c], v); });
      }
      return caps;
    });
    expect(kicked[1] - still[1]).toBeGreaterThan(0.04);
    expect(kicked[38] - still[38]).toBeLessThan((kicked[1] - still[1]) / 3);
  });

  test('those that somebody sings rise above the rest, and are told apart', () => {
    const bars = new Bars(56);
    run(bars, heard(() => 0.8, { lead: 0.9, pitch: 0.5 }), 0.6);
    const sung = Math.floor(placeOf(soundsAt(0.5)) * 56);
    expect(bars.sung[sung]).toBeGreaterThan(0.7);
    const others = [...bars.level].filter((_, i) => bars.sung[i] < 0.05);
    expect(others.length).toBeGreaterThan(20);
    expect(bars.level[sung]).toBeGreaterThan(Math.max(...others) * 1.2);
    run(bars, heard(() => 0.8, { lead: 0, pitch: 0.5 }), 1);
    expect(Math.max(...bars.sung)).toBeLessThan(0.05);
  });
});

describe('the ridge', () => {
  test('leaves its last outlines where they were', () => {
    const ridge = new Ridge();
    run(ridge, heard((p) => Math.exp(-(((p - 0.3) * 12) ** 2))), 0.2);
    const newest = ridge.outline(1);
    const before = Float32Array.from(newest.height);
    const age = newest.age;
    run(ridge, heard(() => 0), 0.2);
    const same = Array.from({ length: OUTLINES }, (_, i) => ridge.outline(i + 1)).find((o) => Math.abs(o.age - age - 0.2) < 1e-3)!;
    expect(Array.from(same.height)).toEqual(Array.from(before));
  });

  test('keeps sixteen of them, evenly spaced in time on any screen', () => {
    for (const fps of [24, 60, 144]) {
      const ridge = new Ridge();
      run(ridge, heard((p) => p), 4, fps);
      const ages = Array.from({ length: OUTLINES }, (_, i) => ridge.outline(i + 1).age);
      expect(ages[0]).toBeLessThan(ages[1]);
      const gaps = ages.slice(1).map((a, i) => a - ages[i]);
      for (const gap of gaps) expect(gap).toBeCloseTo(gaps[0], 6);
      expect(ages.at(-1)).toBeGreaterThan(0.8);
      expect(ages.at(-1)).toBeLessThan(2);
    }
  });

  test('is a smooth curve, and says how steep it is', () => {
    const ridge = new Ridge();
    run(ridge, heard((p) => (Math.round(p * 63) % 9 === 0 ? 1 : 0.1), { lead: 0.8, pitch: 0.6 }), 0.5);
    const { height, slope } = ridge.outline(0);
    const step = 1 / (height.length - 1);
    for (let i = 2; i < height.length - 2; i++) {
      expect(Math.abs(height[i + 1] - 2 * height[i] + height[i - 1]), `a corner at ${i}`).toBeLessThan(0.03);
      expect(slope[i]).toBeCloseTo((height[i + 1] - height[i - 1]) / (2 * step), 3);
    }
  });
});
