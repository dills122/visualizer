// Synthetic mono audio at 44.1 kHz, with known tempo and structure.
export const RATE = 44100;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const buffer = (seconds: number) => new Float32Array(Math.round(seconds * RATE));

export function sine(hz: number, seconds: number, gain = 0.7): Float32Array {
  return buffer(seconds).map((_, i) => gain * Math.sin((2 * Math.PI * hz * i) / RATE));
}

export function noise(seconds: number, gain: number, seed = 1): Float32Array {
  const r = rng(seed);
  return buffer(seconds).map(() => gain * (r() * 2 - 1));
}

function addKick(out: Float32Array, at: number, gain = 0.8) {
  const start = Math.round(at * RATE);
  let phase = 0;
  for (let i = 0; i < 0.28 * RATE && start + i < out.length; i++) {
    const t = i / RATE;
    phase += (2 * Math.PI * (46 + 130 * Math.exp(-t / 0.025))) / RATE;
    out[start + i] += gain * Math.sin(phase) * Math.exp(-t / 0.09) * Math.min(1, t / 0.001);
  }
}

function addNoiseHit(out: Float32Array, at: number, gain: number, decay: number, r: () => number) {
  const start = Math.round(at * RATE);
  let previous = 0;
  for (let i = 0; i < decay * 6 * RATE && start + i < out.length; i++) {
    const white = r() * 2 - 1;
    out[start + i] += gain * (white - previous) * 0.5 * Math.exp(-i / RATE / decay);
    previous = white;
  }
}

function addPad(out: Float32Array, from: number, to: number, gain = 0.12) {
  const notes = [220, 261.6, 329.6, 440.7];
  for (let i = Math.round(from * RATE); i < Math.min(out.length, to * RATE); i++) {
    const t = i / RATE;
    let v = 0;
    for (let n = 0; n < notes.length; n++) {
      v += Math.sin(2 * Math.PI * notes[n] * t) * (0.7 + 0.3 * Math.sin(2 * Math.PI * (0.07 + n * 0.031) * t + n));
    }
    const fade = Math.min(1, (t - from) / 1.5, (to - t) / 0.05);
    out[i] += gain * v * Math.max(0, fade);
  }
}

export function pad(seconds: number): Float32Array {
  const out = buffer(seconds);
  addPad(out, 0, seconds);
  return out;
}

interface GrooveOptions { from?: number; skipKicks?: number[]; seed?: number }

function addGroove(out: Float32Array, bpm: number, from: number, to: number, opts: GrooveOptions = {}) {
  const r = rng(opts.seed ?? 7);
  const beat = 60 / bpm;
  for (let n = 0; from + n * beat < to - 1e-6; n++) {
    const at = from + n * beat;
    if (!opts.skipKicks?.includes(n)) addKick(out, at);
    if (n % 2 === 1) addNoiseHit(out, at, 0.25, 0.05, r);
    addNoiseHit(out, at + beat / 2, 0.16, 0.02, r);
  }
}

export function fourOnFloor(bpm: number, seconds: number, opts: GrooveOptions = {}): Float32Array {
  const out = buffer(seconds);
  addGroove(out, bpm, opts.from ?? 0, seconds, opts);
  return out;
}

export function breakbeat(bpm: number, seconds: number): Float32Array {
  const out = buffer(seconds);
  const r = rng(11);
  const beat = 60 / bpm;
  for (let bar = 0; bar * 4 * beat < seconds; bar++) {
    const at = bar * 4 * beat;
    addKick(out, at);
    addKick(out, at + 2.5 * beat);
    addNoiseHit(out, at + beat, 0.5, 0.06, r);
    addNoiseHit(out, at + 3 * beat, 0.5, 0.06, r);
    for (let h = 0; h < 8; h++) addNoiseHit(out, at + (h * beat) / 2, 0.12, 0.015, r);
  }
  return out;
}

/** Laid-back hip-hop: two kicks and two snares a bar, with hi-hats so busy that it could be taken for twice as fast. */
export function slowHop(bpm: number, seconds: number): Float32Array {
  const out = buffer(seconds);
  const r = rng(13);
  const beat = 60 / bpm;
  for (let bar = 0; bar * 4 * beat < seconds; bar++) {
    const at = bar * 4 * beat;
    for (const b of [0, 2.5]) addKick(out, at + b * beat);
    for (const b of [1, 3]) addNoiseHit(out, at + b * beat, 0.4, 0.06, r);
    for (let h = 0; h < 8; h++) addNoiseHit(out, at + (h * beat) / 2, 0.3, 0.02, r);
  }
  return out;
}

/** Kicks on 1, 2.5 and 4: the pattern repeats more every beat and a half than it does every beat. */
export function dottedBreak(bpm: number, seconds: number): Float32Array {
  const out = buffer(seconds);
  const r = rng(12);
  const beat = 60 / bpm;
  for (let bar = 0; bar * 4 * beat < seconds; bar++) {
    const at = bar * 4 * beat;
    for (const b of [0, 1.5, 3]) addKick(out, at + b * beat);
    for (let h = 0; h < 8; h++) addNoiseHit(out, at + (h * beat) / 2, h === 2 || h === 6 ? 0.3 : 0.12, 0.02, r);
  }
  return out;
}

/** A steady pad with a faint low note that comes and goes every eight seconds. */
export function padWithFaintBass(seconds: number, bass = 0.004): Float32Array {
  const out = pad(seconds);
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    const swell = t % 16 < 8 ? Math.min(1, (t % 16) / 0.2) : 0;
    out[i] += bass * swell * Math.sin(2 * Math.PI * 50 * t);
  }
  return out;
}

/** Low notes swelling slowly against each other, with no attacks at all. */
export function drone(seconds: number): Float32Array {
  const notes = [41.2, 41.9, 55, 55.6, 82.4, 83.5, 110, 111.3];
  return buffer(seconds).map((_, i) => {
    const t = i / RATE;
    let v = 0;
    notes.forEach((hz, n) => { v += Math.sin(2 * Math.PI * hz * t + n) * (0.6 + 0.4 * Math.sin(2 * Math.PI * (0.11 + n * 0.043) * t + n)); });
    return 0.07 * v * Math.min(1, t / 2);
  });
}

/** Loud chords every three sixteenths, starting over every two bars, over soft kicks: common in trance. */
export function dottedRiff(bpm: number, seconds: number, kick = 0.25): Float32Array {
  const out = buffer(seconds);
  const beat = 60 / bpm;
  for (let n = 0; n * beat < seconds; n++) addKick(out, n * beat, kick);
  for (let phrase = 0; phrase * 8 * beat < seconds; phrase++) {
    for (let step = 0; step < 32; step += 3) {
      const start = Math.round((phrase * 8 + step / 4) * beat * RATE);
      for (let i = 0; i < 0.3 * RATE && start + i < out.length; i++) {
        const t = i / RATE;
        let v = 0;
        for (const hz of [220, 330, 440, 660, 880, 1320]) v += Math.sin(2 * Math.PI * hz * t);
        out[start + i] += 0.09 * v * Math.exp(-t / 0.08) * Math.min(1, t / 0.002);
      }
    }
  }
  return out;
}

/** 32 beats of groove, 32 of breakdown, then 64 of groove with the pad on top. */
export function songWithDrop(bpm: number) {
  const beat = 60 / bpm;
  const breakAt = 32 * beat;
  const dropAt = 64 * beat;
  const end = 128 * beat;
  const samples = buffer(end);
  addGroove(samples, bpm, 0, breakAt);
  addPad(samples, breakAt, dropAt);
  addGroove(samples, bpm, dropAt, end);
  addPad(samples, dropAt, end, 0.08);
  return { samples, breakAt, dropAt, end };
}

export function concat(...parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export const scale = (x: Float32Array, gain: number) => x.map((v) => v * gain);

/** Rolls off everything below `hz`, by 24 dB an octave. */
function withoutBass(x: Float32Array, hz: number): Float32Array {
  const w = (2 * Math.PI * hz) / RATE;
  return [0.5412, 1.3066].reduce((input, q) => {
    const alpha = Math.sin(w) / (2 * q);
    const c = Math.cos(w);
    const gain = (1 + c) / 2 / (1 + alpha);
    let [x1, x2, y1, y2] = [0, 0, 0, 0];
    return input.map((v) => {
      const y = gain * (v - 2 * x1 + x2) + (2 * c * y1 - (1 - alpha) * y2) / (1 + alpha);
      [x2, x1, y2, y1] = [x1, v, y1, y];
      return y;
    });
  }, x);
}

/** Adds the echoes of a room, 8 dB louder in all than the sound itself, that take `seconds` to die away by 60 dB. */
function echoing(x: Float32Array, seconds: number): Float32Array {
  const r = rng(5);
  const echoes = Array.from({ length: Math.round(seconds * 1000) }, (_, n) => {
    const at = 0.004 + (n + r()) / 1000;
    return { delay: Math.round(at * RATE), gain: (r() < 0.5 ? -1 : 1) * 10 ** ((-3 * at) / seconds) };
  });
  const share = Math.sqrt(10 ** 0.8 / echoes.reduce((sum, e) => sum + e.gain ** 2, 0));
  const wet = new Float32Array(x.length);
  for (const { delay, gain } of echoes) for (let i = delay; i < x.length; i++) wet[i] += gain * share * x[i - delay];
  let dull = 0; // walls and curtains swallow the high notes first
  return x.map((v, i) => v + (dull += 0.5 * (wet[i] - dull)));
}

function atLevel(x: Float32Array, db: number): Float32Array {
  const heard = x.filter((v) => v !== 0);
  return scale(x, 10 ** (db / 20) / Math.sqrt(heard.reduce((sum, v) => sum + v * v, 0) / heard.length));
}

/** The noise of a room as a phone hears it, at `db` below full scale: deep more than high, and never still. */
export function roomNoise(seconds: number, db: number, seed = 3): Float32Array {
  let [a, b, c] = [0, 0, 0];
  const pink = noise(seconds, 1, seed).map((w) => {
    a = 0.99765 * a + w * 0.099;
    b = 0.963 * b + w * 0.2965;
    c = 0.57 * c + w * 1.0527;
    return a + b + c + w * 0.1848;
  });
  return atLevel(withoutBass(pink, 150), db);
}

/** Two sounds at once. The second may be longer. */
export const mixed = (x: Float32Array, y: Float32Array) => y.map((v, i) => v + (x[i] ?? 0));

/** What a phone on a table hears of a small speaker across the room: more echo than music, and no deep notes. */
export function acrossTheRoom(song: Float32Array, db = -45, echo = 0.6): Float32Array {
  return atLevel(withoutBass(echoing(withoutBass(song, 90), echo), 150), db);
}

export interface Sung { at: number; hz: number; seconds: number }

/** Someone singing vowels, with a little breath at the start of each and a trembling voice, two beats in. */
export function singing(bpm: number, seconds: number, seed = 5): { samples: Float32Array; notes: Sung[] } {
  const samples = buffer(seconds);
  const notes: Sung[] = [];
  const r = rng(seed);
  const vowels = [[730, 1090, 2440], [270, 2290, 3010], [530, 1840, 2480], [570, 840, 2410], [300, 870, 2240]];
  const scaleSteps = [0, 2, 4, 7, 9];
  const beat = 60 / bpm;
  let at = 2 * beat;
  for (let n = 0; at < seconds - 1; n++) {
    const length = beat * [0.75, 1.25, 0.5, 1.5, 1][n % 5];
    if (n % 11 !== 10) {
      const hz = 330 * 2 ** (scaleSteps[Math.floor(r() * 5)] / 12);
      const vowel = vowels[Math.floor(r() * 5)];
      notes.push({ at, hz, seconds: length * 0.88 });
      const ringing = vowel.map(() => [0, 0]);
      const count = Math.floor(length * 0.88 * RATE);
      const start = Math.round(at * RATE);
      let phase = 0;
      for (let i = 0; i < count && start + i < samples.length; i++) {
        const t = i / RATE;
        phase += (hz * (1 + 0.012 * Math.sin(2 * Math.PI * 5.5 * t) * Math.min(1, t * 4))) / RATE;
        const throat = (phase % 1 < 0.1 ? 1 : -0.11) + (t < 0.05 ? (r() - 0.5) * 1.2 : 0);
        let v = 0;
        vowel.forEach((centre, k) => {
          const q = Math.exp((-Math.PI * 90) / RATE);
          const y = throat * (1 - q) * 6 + 2 * q * Math.cos((2 * Math.PI * centre) / RATE) * ringing[k][0] - q * q * ringing[k][1];
          ringing[k] = [y, ringing[k][0]];
          v += y / (k + 1);
        });
        samples[start + i] += v * Math.min(1, t / 0.025, (count - i) / RATE / 0.05);
      }
    }
    at += length;
  }
  return { samples, notes };
}

/** The first sound with the second laid over it, `db` louder or softer than it. */
export function over(bed: Float32Array, voice: Float32Array, db = 0): Float32Array {
  const power = (x: Float32Array) => x.reduce((sum, v) => sum + v * v, 0) / x.length;
  const gain = Math.sqrt(power(bed) / power(voice)) * 10 ** (db / 20);
  return bed.map((v, i) => 0.5 * (v + gain * (voice[i] ?? 0)));
}
