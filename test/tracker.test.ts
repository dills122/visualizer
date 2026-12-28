import { describe, expect, test } from 'vitest';
import { Analyzer } from '../src/audio/analyzer';
import { SPECTRUM_BINS, TONES, TONE_PARTS, WAVE_POINTS, type FeatureFrame } from '../src/audio/types';
import { FlashLimiter } from '../src/music/flash';
import { MusicTracker, heardTime, type MusicState } from '../src/music/tracker';
import { RATE, concat, drone, fourOnFloor, pad, songWithDrop } from './signals';

const frame = (time: number, over: Partial<FeatureFrame> = {}): FeatureFrame => ({
  time, level: 0, bass: 0, mid: 0, high: 0, kick: 0, hat: 0, snare: 0, lead: 0, note: 0, pitch: 0.4,
  spectrum: new Float32Array(SPECTRUM_BINS), waveform: new Float32Array(WAVE_POINTS),
  tones: new Float32Array(TONES * TONE_PARTS),
  beat: { anchor: 0, period: 0, confidence: 0 }, intensity: 0, drop: false, ...over,
});

/** Plays samples through the analyzer and tracker at 60 frames a second, as the page does. */
function play(samples: Float32Array, reducedMotion = false): MusicState[] {
  const frames = new Analyzer(RATE).push(samples);
  const tracker = new MusicTracker({ reducedMotion });
  tracker.add(frames);
  const states: MusicState[] = [];
  for (let t = 0; t < samples.length / RATE; t += 1 / 60) states.push({ ...tracker.update(t, 1 / 60) });
  return states;
}
const between = (s: MusicState[], from: number, to: number) => s.filter((m) => m.time >= from && m.time < to);

describe('music tracker', () => {
  test('shows the waveform now being heard, and lets it settle when the sound stops', () => {
    const tracker = new MusicTracker({ reducedMotion: false });
    tracker.add([frame(1, { waveform: new Float32Array(WAVE_POINTS).fill(0.8) })]);
    let m = tracker.update(0.9, 1 / 60);
    expect(m.waveform[10]).toBe(0);
    for (let t = 1; t < 1.1; t += 1 / 60) m = tracker.update(t, 1 / 60);
    expect(m.waveform[10]).toBeGreaterThan(0.75);
    for (let t = 1.1; t < 1.6; t += 1 / 60) m = tracker.update(t, 1 / 60);
    expect(m.waveform[10]).toBeLessThan(0.01);
  });

  test('a kick shows when it is heard, not when it is analysed', () => {
    const tracker = new MusicTracker({ reducedMotion: false });
    tracker.add([frame(0.99), frame(1.0, { kick: 1 }), frame(1.01)]);
    expect(tracker.update(0.995, 1 / 60).kick).toBe(0);
    expect(tracker.update(1.001, 1 / 60).kick).toBeGreaterThan(0.9);
    let later = 1;
    for (let t = 1.001; t < 1.3; t += 1 / 60) later = tracker.update(t, 1 / 60).kick;
    expect(later).toBeLessThan(0.3);
  });

  test('a locked beat carries through a missing kick', () => {
    const states = play(fourOnFloor(120, 20, { skipKicks: [30] })); // the kick at 15 s
    const pulse = (t: number) => Math.max(...between(states, t - 0.03, t + 0.06).map((m) => m.beatPulse));
    expect(pulse(14.5)).toBeGreaterThan(0.8);
    expect(pulse(15)).toBeGreaterThan(0.8);
    expect(Math.min(...between(states, 14.6, 14.95).map((m) => m.beatPulse))).toBeLessThan(0.2);
  });

  test('counts every beat once', () => {
    const states = play(fourOnFloor(128, 30));
    const [a, b] = [between(states, 10, 11)[0], between(states, 25, 26)[0]];
    expect(b.beatCount - a.beatCount).toBeCloseTo((15 * 128) / 60, -0.5);
    for (let i = states.findIndex((m) => m.locked) + 1; i < states.length; i++) {
      expect(states[i].beatCount - states[i - 1].beatCount).toBeLessThanOrEqual(1);
      expect(states[i].beatCount).toBeGreaterThanOrEqual(states[i - 1].beatCount);
    }
  });

  test('coming back to a hidden tab takes one small step', () => {
    const samples = fourOnFloor(120, 50);
    const tracker = new MusicTracker({ reducedMotion: false });
    tracker.add(new Analyzer(RATE).push(samples));
    for (let t = 0; t < 12; t += 1 / 60) tracker.update(t, 1 / 60);
    const before = { ...tracker.update(12, 1 / 60) };
    const back = { ...tracker.update(42, 30) };
    expect(back.dt).toBe(0.05);
    expect(back.flow - before.flow).toBeLessThan(0.3);
    expect(back.beatCount).toBeGreaterThan(before.beatCount);
    const pulses = [back.beatPulse];
    for (let t = 42 + 1 / 60; t < 42.4; t += 1 / 60) pulses.push(tracker.update(t, 1 / 60).beatPulse);
    const rises = pulses.filter((p, i) => i > 0 && p > pulses[i - 1] + 0.3).length;
    expect(rises).toBeLessThanOrEqual(1);
  });

  test('music without a beat does not pulse', () => {
    expect(Math.max(...between(play(pad(20)), 3, 20).map((m) => m.beatPulse))).toBeLessThan(0.1);
  });

  test('a low drone does not pulse either', () => {
    const states = between(play(drone(24)), 3, 24);
    const rises = states.filter((m, i) => i > 0 && m.beatPulse > states[i - 1].beatPulse + 0.2).length;
    expect(rises).toBeLessThan(3);
  });

  test('settles when the music stops', () => {
    const states = play(concat(fourOnFloor(124, 10), new Float32Array(RATE * 4)));
    for (const m of between(states, 13, 14)) {
      for (const v of [m.level, m.bass, m.mid, m.high, m.kick, m.hat, m.beatPulse, m.flash]) expect(v).toBeLessThan(0.02);
    }
  });

  test('settles when frames stop arriving, as on pause', () => {
    const tracker = new MusicTracker({ reducedMotion: false });
    tracker.add(new Analyzer(RATE).push(fourOnFloor(124, 10)));
    for (let t = 0; t < 10; t += 1 / 60) tracker.update(t, 1 / 60);
    let m = tracker.update(10, 1 / 60);
    for (let i = 0; i < 180; i++) m = tracker.update(10, 1 / 60); // the clock is stopped too
    for (const v of [m.level, m.bass, m.kick, m.beatPulse, m.flash]) expect(v).toBeLessThan(0.02);
    expect(Math.max(...m.spectrum)).toBeLessThan(0.02);
  });

  test('a drop is felt for a few seconds, and motion runs faster in loud parts', () => {
    const song = songWithDrop(128);
    const states = play(song.samples);
    const rate = (from: number, to: number) => {
      const part = between(states, from, to);
      return (part[part.length - 1].flow - part[0].flow) / (to - from);
    };
    expect(Math.max(...between(states, song.dropAt, song.dropAt + 1.2).map((m) => m.drop))).toBeGreaterThan(0.9);
    expect(between(states, song.dropAt + 6, song.dropAt + 7)[0].drop).toBeLessThan(0.3);
    expect(rate(song.dropAt + 2, song.dropAt + 10)).toBeGreaterThan(2 * rate(song.breakAt + 5, song.dropAt - 1));
  });
});

describe('phrases', () => {
  /** Song times at which a new phrase began, while playing `from`..`to` of the song. */
  function phrases(tracker: MusicTracker, samples: Float32Array, stream: number, from: number, to: number): number[] {
    const part = samples.subarray(Math.round(from * RATE), Math.round(to * RATE));
    const analyzer = new Analyzer(RATE, stream);
    tracker.add(analyzer.push(part));
    const at: number[] = [];
    let last: number | null = null;
    for (let t = 0; t < to - from; t += 1 / 60) {
      const { phrase, phraseBeat } = tracker.update(stream + t, 1 / 60, from + t);
      if (last !== null && phrase !== last && phraseBeat < 2) at.push(from + t); // as the director sees it
      last = phrase;
    }
    return at;
  }
  const beatsOff = (t: number, start: number, bpm: number) => {
    const phrase = ((t - start) * bpm) / 60 / 32;
    return (phrase - Math.round(phrase)) * 32;
  };

  test.each([100, 124, 128, 140, 174])('begin every 32 beats from the first sound at %i BPM', (bpm) => {
    const samples = fourOnFloor(bpm, 70, { from: 0.21 });
    const at = phrases(new MusicTracker({ reducedMotion: false }), samples, 5, 0, 70);
    expect(at.length).toBeGreaterThanOrEqual(3);
    for (const t of at) expect(Math.abs(beatsOff(t, 0.21, bpm)), `at ${t.toFixed(2)} s`).toBeLessThan(0.2);
  });

  test('stay in step after a seek', () => {
    const samples = fourOnFloor(126, 120, { from: 0.1 });
    const tracker = new MusicTracker({ reducedMotion: false });
    phrases(tracker, samples, 5, 0, 20);
    tracker.reset('seek');
    const at = phrases(tracker, samples, 40, 71.3, 119);
    expect(at.length).toBeGreaterThanOrEqual(2);
    for (const t of at) expect(Math.abs(beatsOff(t, 0.1, 126)), `at ${t.toFixed(2)} s`).toBeLessThan(0.2);
  });

  test('stay in step after a pause', () => {
    const samples = fourOnFloor(126, 60, { from: 0.1 });
    const tracker = new MusicTracker({ reducedMotion: false });
    const analyzer = new Analyzer(RATE, 0);
    tracker.add(analyzer.push(samples.subarray(0, 20 * RATE)));
    for (let t = 0; t < 20; t += 1 / 60) tracker.update(t, 1 / 60, t);
    for (let t = 20; t < 27.3; t += 1 / 60) tracker.update(t, 1 / 60, 20); // no frames, and the song stands still
    analyzer.resume(27.3, 7.3);
    tracker.add(analyzer.push(samples.subarray(20 * RATE)));
    let last = tracker.update(27.3, 1 / 60, 20).phrase;
    const at: number[] = [];
    for (let t = 27.3; t < 67; t += 1 / 60) {
      const { phrase, phraseBeat } = tracker.update(t, 1 / 60, t - 7.3);
      if (phrase !== last && phraseBeat < 2) at.push(t - 7.3);
      last = phrase;
    }
    expect(at.length).toBeGreaterThanOrEqual(2);
    for (const t of at) expect(Math.abs(beatsOff(t, 0.1, 126)), `at ${t.toFixed(2)} s`).toBeLessThan(0.2);
  });

  test('start again at a drop', () => {
    const beat = 60 / 128;
    const groove = fourOnFloor(128, 60 * beat);
    const samples = concat(groove, pad(20 * beat), fourOnFloor(128, 100 * beat));
    const at = phrases(new MusicTracker({ reducedMotion: false }), samples, 0, 0, 175 * beat);
    const drop = 80 * beat;
    const after = at.filter((t) => t > drop - 0.1);
    expect(Math.abs(after[0] - drop)).toBeLessThan(0.6);
    for (const t of after.slice(1)) expect(Math.abs(beatsOff(t, drop, 128))).toBeLessThan(0.2);
    expect(after.length).toBeGreaterThanOrEqual(3);
  });
});

describe('a hidden tab', () => {
  test('a drop that lands while the page stalls is late, not lost', () => {
    const song = songWithDrop(128);
    const tracker = new MusicTracker({ reducedMotion: false });
    tracker.add(new Analyzer(RATE).push(song.samples));
    let t = 0;
    for (; t < song.dropAt - 0.1; t += 1 / 60) tracker.update(t, 1 / 60);
    const before = tracker.update(t, 1 / 60).phrase;
    t += 0.7;
    const m = tracker.update(t, 0.7);
    expect(m.drop).toBe(1);
    expect(m.phrase).toBeGreaterThan(before);
    // The phrase is still counted from the drop itself.
    for (; m.phraseBeat < 16 && t < song.dropAt + 12; t += 1 / 60) tracker.update(t, 1 / 60);
    expect(Math.abs(t - song.dropAt - (16 * 60) / 128)).toBeLessThan(0.1);
  });

  test('a kick that passed during a stall is not shown late', () => {
    const tracker = new MusicTracker({ reducedMotion: false });
    tracker.add([frame(1, { kick: 1 }), frame(1.5)]);
    tracker.update(0.9, 1 / 60);
    expect(tracker.update(1.5, 0.6).kick).toBe(0);
  });

  test('a drop just after a hidden page last kept up is not left waiting', () => {
    const tracker = new MusicTracker({ reducedMotion: false });
    tracker.add([frame(1), frame(1.5, { drop: true }), frame(2), frame(3), frame(4)]);
    for (const t of [1, 2, 3, 4]) tracker.keepUp(t);
    expect(tracker.update(4.02, 1 / 60).drop).toBeLessThan(0.05);
  });

  test('a drop that passed while hidden is over when the page returns', () => {
    const song = songWithDrop(128);
    const tracker = new MusicTracker({ reducedMotion: false });
    const frames = new Analyzer(RATE).push(song.samples);
    let hiddenAt = 0;
    for (const f of frames) {
      tracker.add([f]);
      if (f.time < song.dropAt - 3) tracker.update(f.time, 1 / 60);
      else if (f.time < song.dropAt + 15) tracker.keepUp(f.time);
      else { hiddenAt = f.time; break; }
    }
    const back = tracker.update(hiddenAt, 18);
    expect(back.drop).toBeLessThan(0.05);
    expect(back.flash).toBeLessThan(0.36);
  });
});

describe('music that nobody draws', () => {
  const second = Array.from({ length: 86 }, (_, i) => i / 86);

  test('does not pile up, as when the graphics have failed for good and the song plays on', () => {
    const tracker = new MusicTracker({ reducedMotion: false });
    let longest = 0;
    let late = 0;
    for (let s = 0; s < 600; s++) {
      for (const part of second) {
        tracker.add([frame(s + part)]);
        late = tracker.behind ? 0 : late + 1; // what waits is what has come since it was last cleared
        if (tracker.behind) tracker.keepUp(s + part);
        longest = Math.max(longest, late);
      }
    }
    expect(longest / 86).toBeLessThan(3);
    expect(tracker.behind).toBe(false);
  });

  test('is not mistaken for music still on its way through slow headphones', () => {
    const tracker = new MusicTracker({ reducedMotion: false });
    for (let s = 0; s < 20; s++) {
      for (const part of second) {
        tracker.add([frame(s + part)]);
        expect(tracker.behind).toBe(false);
        tracker.update(s + part - 0.9, 1 / 86);
      }
    }
  });
});

describe('heard time', () => {
  test('allows for output latency', () => {
    expect(heardTime({ currentTime: 10, baseLatency: 0.01, outputLatency: 0.2 })).toBeCloseTo(9.8);
  });
  test('allows for sound from elsewhere arriving late', () => {
    // It is audible 0.03 s after being made and gets here after 0.07 s, so what is heard now has yet to arrive.
    expect(heardTime({ currentTime: 10, baseLatency: 0.01, outputLatency: 0.03 }, 0.07)).toBeCloseTo(10.04);
    expect(heardTime({ currentTime: 10, baseLatency: 0.01, outputLatency: 0.2 }, 0.07)).toBeCloseTo(9.87);
  });

  test('falls back to base latency where output latency is missing', () => {
    expect(heardTime({ currentTime: 10, baseLatency: 0.01 })).toBeCloseTo(9.99);
    expect(heardTime({ currentTime: 10, baseLatency: 0.01, outputLatency: 0 })).toBeCloseTo(9.99);
  });
});

describe('flash limiter', () => {
  test('allows at most three flashes in any second', () => {
    const limiter = new FlashLimiter();
    const lit: number[] = [];
    for (let i = 0; i < 160; i++) if (limiter.trigger(1, i / 16) > 0) lit.push(i / 16);
    expect(lit.length).toBeGreaterThan(20);
    for (const t of lit) expect(lit.filter((u) => u >= t && u < t + 1).length).toBeLessThanOrEqual(3);
  });

  test('a drop after a kick still gets its flash', () => {
    const limiter = new FlashLimiter();
    expect(limiter.trigger(0.3, 10)).toBeGreaterThan(0);
    expect(limiter.trigger(1, 10.34)).toBe(1);
  });

  test.each([['connected', -0.2], ['taken off', 0.25]])('allows no more when headphones are %s, and what is heard jumps', (_, jump) => {
    for (let jumpAt = 1; jumpAt < 2; jumpAt += 0.1) {
      const tracker = new MusicTracker({ reducedMotion: false });
      const lit: number[] = [];
      let heard = 10;
      let last = 0;
      for (let i = 0; i < 240; i++) {
        if (i === Math.round(jumpAt * 60)) heard += jump;
        heard += 1 / 60;
        tracker.add([frame(heard, { kick: i % 7 === 0 ? 1 : 0, intensity: 1 })]); // more than eight hits a second
        const { flash } = tracker.update(heard, 1 / 60);
        if (flash > last + 0.02) lit.push(i);
        last = flash;
      }
      expect(lit.length).toBeGreaterThan(5);
      for (const i of lit) expect(lit.filter((j) => j >= i && j < i + 60).length, `jumping at ${jumpAt.toFixed(1)} s`).toBeLessThanOrEqual(3);
    }
  });

  test('follows a wish for less motion when it changes', () => {
    let reducedMotion = false;
    const tracker = new MusicTracker({ get reducedMotion() { return reducedMotion; } });
    const flash = (at: number) => {
      tracker.add([frame(at, { drop: true })]);
      return tracker.update(at, 1).flash;
    };
    expect(flash(1)).toBe(1);
    reducedMotion = true;
    for (let i = 0; i < 60; i++) tracker.update(1.5, 1 / 60);
    expect(flash(3)).toBeCloseTo(0.25);
  });

  test('reduced motion keeps flash low', () => {
    const song = songWithDrop(128);
    const calm = play(song.samples, true);
    const full = play(song.samples, false);
    expect(Math.max(...calm.map((m) => m.flash))).toBeLessThanOrEqual(0.25);
    expect(Math.max(...full.map((m) => m.flash))).toBeGreaterThan(0.5);
  });
});

describe('the tune', () => {
  const step = 1 / 60;
  /** A tracker that has heard `lead` at `pitch` for a second, with a note at the start. */
  const sung = (lead: number, pitch: number) => {
    const t = new MusicTracker({ reducedMotion: false });
    let s!: MusicState;
    for (let i = 0; i < 60; i++) {
      t.add([frame(i * step, { level: 0.8, lead, pitch, note: i === 0 ? 1 : 0 })]);
      s = t.update(i * step, step);
    }
    return { t, s };
  };

  test('a note lights up and dies away more slowly than a kick', () => {
    const t = new MusicTracker({ reducedMotion: false });
    t.add([frame(0, { note: 1, kick: 1, snare: 1 })]);
    const s = { ...t.update(0, step) };
    expect(s.note).toBeCloseTo(1);
    expect(s.snare).toBeCloseTo(1);
    for (let i = 1; i < 15; i++) { t.add([frame(i * step)]); Object.assign(s, t.update(i * step, step)); }
    expect(s.note).toBeGreaterThan(s.kick);
    expect(s.note).toBeLessThan(0.6);
  });

  test('the height glides to the note that is sung, and stays there when nobody sings', () => {
    const { t, s } = sung(0.8, 0.9);
    expect(s.pitch).toBeCloseTo(0.9, 1);
    let later = s;
    for (let i = 60; i < 120; i++) { t.add([frame(i * step, { pitch: 0.1 })]); later = t.update(i * step, step); }
    expect(later.pitch).toBeCloseTo(0.9, 1);
    expect(later.lead).toBeLessThan(0.05);
  });

  test('singing moves things along, even without a beat', () => {
    expect(sung(1, 0.5).s.flow).toBeGreaterThan(1.15 * sung(0, 0.5).s.flow);
  });

  test('hands on the tones at the moment they are heard, and drops them when the music is gone', () => {
    const tracker = new MusicTracker({ reducedMotion: false });
    const tones = new Float32Array(TONES * TONE_PARTS);
    tones.set([0.5, 0.9, -0.4, 0.1]);
    tracker.add([frame(1), frame(1.1, { tones })]);
    expect(tracker.update(1.05, 1 / 60).tones[1]).toBe(0);
    expect(Array.from(tracker.update(1.11, 1 / 60).tones.slice(0, 4))).toEqual([0.5, 0.9, -0.4, 0.1].map(Math.fround));
    for (let t = 1.12; t < 1.6; t += 1 / 60) tracker.update(t, 1 / 60);
    expect(tracker.update(1.6, 1 / 60).tones[1]).toBe(0);
  });
});
