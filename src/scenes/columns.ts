import type { MusicState } from '../music/tracker';
import { Notes } from './singer';

/** How far the places of the notes are bent, and round which pitch, to give those that voices sing the most room. */
export const BEND = 0.12;
export const CENTRE = 0.4;
/** From the lowest sound of the spectrum to its highest, and from the lowest note of a tune, in Hz. */
const [LOW, HIGH, LOWEST_NOTE, OCTAVES] = [30, 16000, 98, 3.5];
/** An octave, and the whole range of a tune, as parts of the spectrum. */
export const OCTAVE = 1 / Math.log2(HIGH / LOW);
export const TUNE_SPAN = OCTAVES * OCTAVE;

/** Where a pitch stands from left to right, 0..1. */
export const placeOf = (pitch: number): number =>
  pitch + BEND * (Math.sin(2 * Math.PI * (pitch - CENTRE)) + Math.sin(2 * Math.PI * CENTRE));

/** The pitch that stands at a place. */
export function pitchAt(place: number): number {
  let [from, to] = [0, 1];
  for (let i = 0; i < 40; i++) {
    const half = (from + to) / 2;
    if (placeOf(half) < place) from = half; else to = half;
  }
  return (from + to) / 2;
}

/** The pitch in the spectrum of the `overtone`th part of a sung note, from what `MusicState` calls its pitch. */
export const soundsAt = (sung: number, overtone = 1): number =>
  Math.log2((LOWEST_NOTE / LOW) * overtone) * OCTAVE + TUNE_SPAN * sung;

/** How clearly the parts of a sung note are shown, from the note itself upward. */
export const PARTS = [1, 0.6, 0.42] as const;

/** Bars, each of which is two when they are thin. More of them in a wider window. */
export const MOST = 96;
export const countFor = (aspect: number): number => 2 * Math.min(MOST / 2, Math.max(9, Math.round(aspect * 15)));

/** The highest a bar gets, on a display that is 1 high, and how high the loudest get that nobody sings. */
export const TOP = 0.6;
const REST = 0.54;
/** How far a bar sinks in a second. */
const SINK = 0.62;
/** A cap falls slowly at first, and its speed grows by this much of itself in a second. */
const HASTE = 6;
const NUDGE = 0.13;
/** How high a kick throws the lowest caps, how hard they come down, and how long it takes to be felt at the other end. */
const THROW = 0.12;
const PULL = 12;
const CROSSING = 0.16;

const ease = (now: number, target: number, dt: number, rise: number, fall: number) =>
  now + (target - now) * (1 - Math.exp(-dt / (target > now ? rise : fall)));

/** How loud the music is from `from` to `to`, both pitches. */
function loudest(spectrum: Float32Array, from: number, to: number): number {
  const last = spectrum.length - 1;
  const at = ((from + to) / 2) * last;
  const low = Math.min(last - 1, Math.floor(at));
  let most = spectrum[low] + (spectrum[low + 1] - spectrum[low]) * (at - low);
  for (let i = Math.ceil(from * last); i <= to * last; i++) most = Math.max(most, spectrum[i]);
  return most;
}

const height = (loud: number, m: Pick<MusicState, 'intensity'>, sings: number) =>
  loud ** 1.25 * REST * (0.72 + 0.28 * m.intensity) * (1 - 0.3 * sings);
const sungHeight = (share: number) => (0.42 + 0.13 * share) * Math.min(1, Math.max(0, share * 4 - 0.4));

/** The bars of a spectrum display. They jump up at once and sink steadily, and each throws a cap that hangs, then drops. */
export class Bars {
  /** How loud each one is, how high it stands, and its cap; and by how much it is sung. All 0..1. */
  readonly loud: Float32Array;
  readonly level: Float32Array;
  readonly cap: Float32Array;
  readonly sung: Float32Array;
  /** How high it has stood lately. */
  readonly usual: Float32Array;
  private readonly edges: number[];
  /** Where each cap is without its hop, and how fast it falls; how high it has hopped, and how fast it rises. */
  private readonly rests: Float32Array;
  private readonly falls: Float32Array;
  private readonly hops: Float32Array;
  private readonly rises: Float32Array;
  private readonly notes = new Notes();
  private sings = 0;
  /** 1 when a note begins, then dying away. */
  private struck = 0;
  private kick = 0;
  private drop = 0;
  /** How far the last kick has run, 0..1, and how strong it was. */
  private front = 9;
  private force = 0;

  constructor(readonly count: number) {
    const none = () => new Float32Array(count);
    [this.loud, this.level, this.cap, this.sung] = [none(), none(), none(), none()];
    this.usual = none();
    [this.rests, this.falls, this.hops, this.rises] = [none(), none(), none(), none()];
    this.edges = Array.from({ length: count + 1 }, (_, i) => pitchAt(i / count));
  }

  update(m: MusicState): void {
    const { count, edges, rests, falls, hops, rises } = this;
    const dt = m.dt;
    this.sings = ease(this.sings, Math.min(1, m.lead * 1.5), dt, 0.04, 0.2);
    const parts = PARTS.map((clear, i) => ({ clear, at: placeOf(Math.min(1, soundsAt(m.pitch, i + 1))) * count - 0.5 }));
    const begins = this.notes.begins(m);
    this.struck = begins ? 1 : this.struck * Math.exp(-dt / 0.18);
    const dropped = m.drop > this.drop + 0.3;
    this.drop = m.drop;
    if (m.kick > this.kick + 0.15 && m.kick > 0.3) [this.front, this.force] = [0, m.kick];
    this.kick = m.kick;
    const before = this.front;
    this.front = Math.min(9, this.front + dt / CROSSING);

    // The speed grows by itself: v' = HASTE v + NUDGE, so slow screens and fast ones get the same fall.
    const [grown, nudge] = [Math.exp(HASTE * dt), NUDGE / HASTE];
    for (let c = 0; c < count; c++) {
      this.loud[c] = Math.min(1, loudest(m.spectrum, edges[c], edges[c + 1]));
      let share = 0;
      for (const { clear, at } of parts) share = Math.max(share, clear * Math.exp(-(((c - at) / 0.85) ** 2)));
      this.sung[c] = ease(this.sung[c], share * this.sings, dt, 0.05, 0.12);
      const wanted = Math.max(height(this.loud[c], m, this.sings), sungHeight(this.sung[c]) + 0.07 * this.struck * this.sung[c]);
      this.level[c] = Math.min(TOP, Math.max(wanted, this.level[c] - SINK * dt, 0));

      this.usual[c] = ease(this.usual[c], this.level[c], dt, 0.2, 0.5);

      rests[c] -= (falls[c] + nudge) * ((grown - 1) / HASTE) - nudge * dt;
      falls[c] = (falls[c] + nudge) * grown - nudge;
      if (dropped) [rests[c], falls[c]] = [1, 0];
      if (rests[c] <= this.level[c]) [rests[c], falls[c]] = [this.level[c], 0];

      const x = c / count;
      if (x >= before && x < this.front) rises[c] = Math.max(rises[c], Math.sqrt(2 * PULL * THROW * this.force) * Math.exp(-2.2 * x));
      if (begins) rises[c] = Math.max(rises[c], Math.sqrt(2 * PULL * 0.09) * this.sung[c]);
      hops[c] += rises[c] * dt - (PULL * dt * dt) / 2;
      rises[c] -= PULL * dt;
      if (hops[c] <= 0) [hops[c], rises[c]] = [0, 0];
      this.cap[c] = Math.min(1, rests[c] + hops[c]);
    }
  }
}

/** How many outlines the ridge leaves behind it, and seconds from one to the next. */
export const OUTLINES = 16;
export const APART = 0.085;
export const POINTS = 256;

export interface Outline { age: number; height: Float32Array; /** How much it rises over the whole width. */ slope: Float32Array; sung: Float32Array }

/** The same sound as one smooth line, and where it was before. */
export class Ridge {
  private readonly slots: Outline[] = Array.from({ length: OUTLINES + 1 }, () => ({
    age: 99, height: new Float32Array(POINTS), slope: new Float32Array(POINTS), sung: new Float32Array(POINTS),
  }));
  private readonly raw = new Float32Array(POINTS);
  private readonly soft = new Float32Array(POINTS);
  private readonly pitches = Array.from({ length: POINTS }, (_, i) => pitchAt(i / (POINTS - 1)));
  private readonly notes = new Notes();
  private newest = 1;
  private since = 0;
  private sings = 0;
  private struck = 0;

  /** The line as it is now for 0, then the last that was left behind, and so on. */
  outline(back: number): Outline {
    return this.slots[this.slot(back)];
  }

  /** Where it is kept, so that only what has changed need be sent to the graphics card. */
  slot(back: number): number {
    return back === 0 ? 0 : 1 + ((this.newest - 1 - (back - 1) + OUTLINES * 2) % OUTLINES);
  }

  /** Whether an outline has just been left behind. */
  update(m: MusicState): boolean {
    const { raw, soft, pitches } = this;
    const now = this.slots[0];
    const last = m.spectrum.length - 1;
    this.sings = ease(this.sings, Math.min(1, m.lead * 1.5), m.dt, 0.04, 0.2);
    this.struck = this.notes.begins(m) ? 1 : this.struck * Math.exp(-m.dt / 0.18);
    const parts = PARTS.map((clear, i) => ({ clear, at: placeOf(Math.min(1, soundsAt(m.pitch, i + 1))) }));
    for (let i = 0; i < POINTS; i++) {
      const at = pitches[i] * last;
      let [sum, weight] = [0, 0];
      for (let k = Math.max(0, Math.floor(at) - 1); k <= Math.min(last, Math.floor(at) + 2); k++) {
        const w = Math.exp(-((k - at) ** 2) * 1.1);
        sum += w * m.spectrum[k];
        weight += w;
      }
      let share = 0;
      for (const part of parts) share = Math.max(share, part.clear * Math.exp(-(((i / (POINTS - 1) - part.at) / 0.026) ** 2)));
      now.sung[i] = ease(now.sung[i], share * this.sings, m.dt, 0.05, 0.12);
      const sung = now.sung[i] * (0.52 + 0.1 * this.struck);
      raw[i] = Math.max(1.2 * height(sum / weight, m, this.sings) + sung * 0.6, sung, raw[i] - SINK * m.dt);
    }
    now.height.set(raw);
    for (let pass = 0; pass < 3; pass++) {
      soft.set(now.height);
      for (let i = 0; i < POINTS; i++) {
        const [a, b] = [soft[Math.max(0, i - 2)], soft[Math.min(POINTS - 1, i + 2)]];
        now.height[i] = (a + b + 2 * (soft[Math.max(0, i - 1)] + soft[Math.min(POINTS - 1, i + 1)]) + 2 * soft[i]) / 8;
      }
    }
    for (let i = 0; i < POINTS; i++) {
      const [a, b] = [Math.max(0, i - 1), Math.min(POINTS - 1, i + 1)];
      now.slope[i] = ((now.height[b] - now.height[a]) / (b - a)) * (POINTS - 1);
    }
    now.age = 0;
    this.since += m.dt;
    const left = this.since >= APART;
    if (left) {
      this.since %= APART;
      this.newest = (this.newest % OUTLINES) + 1;
      const kept = this.slots[this.newest];
      kept.height.set(now.height);
      kept.slope.set(now.slope);
      kept.sung.set(now.sung);
    }
    for (let back = 1; back <= OUTLINES; back++) this.outline(back).age = this.since + (back - 1) * APART;
    return left;
  }
}
