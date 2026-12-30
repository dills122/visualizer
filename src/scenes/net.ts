import { SPECTRUM_BINS, TONES, TONE_PARTS } from '../audio/types';
import type { MusicState } from '../music/tracker';
import { pitchAt, placeOf, soundsAt } from './columns';
import { Seats } from './seats';
import { Notes } from './singer';

/** Places across the net, moments kept, how many of them a second, and how many seconds are seen. */
export const ACROSS = 128;
export const MOMENTS = 128;
export const RATE = 36;
export const SPAN = 3.2;

/** How wide the ridge of a sung note is. */
const RIDGE = 0.05;
/** How much a side sinks that a sound does not come from, and how much the other one rises. */
const LOWER = 0.85;
const HIGHER = 0.25;

/** How far from the middle a pitch of the spectrum stands on either side, 0..1. */
export const standsAt = placeOf;
/** The same for a sung note. */
export const singsAt = (pitch: number): number => placeOf(soundsAt(pitch));

const ease = (now: number, target: number, dt: number, rise: number, fall = rise) =>
  now + (target - now) * (1 - Math.exp(-dt / (target > now ? rise : fall)));

/**
 * The sound as a cloth that is drawn away from the listener. Its near edge is what sounds now. Low notes are in the
 * middle and high ones at both edges, and what comes from the left speaker lifts the left half, so that a net bent
 * into a ring closes without a seam, and still has its two sides. Whoever sings lifts a ridge on each of them.
 */
export class Net {
  /** For each moment, and each place from left to right: how high, and how much of it is sung. All 0..1. */
  readonly rows = new Float32Array(ACROSS * MOMENTS * 2);
  /** Which row the present is at. Whole numbers are full rows, and the one after is being woven. */
  head = 0;
  private readonly seats = new Seats();
  private readonly notes = new Notes();
  /** For each pitch, which side it comes from, -1..1. */
  private readonly leans = new Float32Array(SPECTRUM_BINS);
  private readonly weights = new Float32Array(SPECTRUM_BINS);
  private readonly pulls = new Float32Array(SPECTRUM_BINS);
  private readonly level = new Float32Array(ACROSS);
  private readonly soft = new Float32Array(ACROSS);
  private readonly sung = new Float32Array(ACROSS);
  /** For each place: how far left or right it is, and where it reads the spectrum. */
  private readonly places = Array.from({ length: ACROSS }, (_, i) => {
    const s = (i / (ACROSS - 1)) * 2 - 1;
    return { s, bin: pitchAt(Math.abs(s)) * (SPECTRUM_BINS - 1) };
  });
  private sings = 0;
  private struck = 0;
  private written = 0;
  private pending = 0;

  /** Notify the renderer only about rows that have changed, including the
   * unfinished one. The offset counts values in rows, even across a wrap. */
  constructor(private readonly onRow?: (rows: Float32Array, offset: number) => void) {}

  update(m: MusicState): void {
    this.listen(m);
    this.lift(m);
    this.pending += m.dt * RATE;
    for (; this.pending >= 1; this.pending -= 1) {
      this.weave(); // what was being woven is now done, however long the frame took
      this.written = (this.written + 1) % MOMENTS;
    }
    this.weave();
    this.head = this.written + this.pending;
  }

  /** What the graphics card reads: how high it was at `s`, -1..1 from left to right, so many seconds ago, and how much was sung. */
  at(s: number, age: number): { height: number; sung: number } {
    const x = ((s + 1) / 2) * (ACROSS - 1);
    const y = this.head - age * RATE + MOMENTS;
    const [i, j] = [Math.min(ACROSS - 2, Math.floor(x)), Math.floor(y)];
    const read = (part: number) => {
      const cell = (a: number, b: number) => this.rows[((b % MOMENTS) * ACROSS + a) * 2 + part];
      const row = (b: number) => cell(i, b) + (cell(i + 1, b) - cell(i, b)) * (x - i);
      return row(j) + (row(j + 1) - row(j)) * (y - j);
    };
    return { height: read(0), sung: read(1) };
  }

  /** Finds out from which side each pitch comes. */
  private listen(m: MusicState): void {
    const { seats, leans, weights, pulls } = this;
    seats.seat(m);
    weights.fill(0);
    pulls.fill(0);
    for (let i = 0; i < TONES; i++) {
      const [pitch, level, place] = m.tones.subarray(i * TONE_PARTS);
      if (level <= 0) continue;
      const bin = pitch * (SPECTRUM_BINS - 1);
      for (let b = Math.max(0, Math.ceil(bin - 3)); b <= Math.min(SPECTRUM_BINS - 1, bin + 3); b++) {
        const weight = level * Math.exp(-(((b - bin) / 1.5) ** 2));
        weights[b] += weight;
        pulls[b] += weight * seats.side(place);
      }
    }
    for (let b = 0; b < SPECTRUM_BINS; b++) {
      leans[b] = weights[b] > 0.02 ? ease(leans[b], pulls[b] / weights[b], m.dt, 0.25) : ease(leans[b], 0, m.dt, 1.5);
    }
  }

  private lift(m: MusicState): void {
    const { level, soft, sung, leans, places } = this;
    this.sings = ease(this.sings, Math.min(1, m.lead * 1.5), m.dt, 0.04, 0.2);
    this.struck = this.notes.begins(m) ? 1 : this.struck * Math.exp(-m.dt / 0.2);
    const between = (values: Float32Array, bin: number) => {
      const low = Math.min(SPECTRUM_BINS - 2, Math.floor(bin));
      return values[low] + (values[low + 1] - values[low]) * (bin - low);
    };
    const sharing = (0.45 + 0.4 * m.intensity) * (1 - 0.35 * this.sings);
    places.forEach(({ s, bin }, i) => {
      // At the fold both sides are the same, or there would be a step.
      const away = Math.min(1, Math.abs(s) / 0.2);
      const lean = between(leans, bin) * Math.sign(s) * away * away * (3 - 2 * away);
      const heard = Math.min(1, between(m.spectrum, bin) * (1 + lean * (lean < 0 ? LOWER : HIGHER)));
      soft[i] = heard ** 1.4 * sharing;
    });
    const note = singsAt(m.pitch);
    places.forEach(({ s }, i) => {
      const [a, b] = [soft[Math.max(0, i - 1)], soft[Math.min(ACROSS - 1, i + 1)]];
      const share = Math.exp(-(((Math.abs(s) - note) / RIDGE) ** 2)) * this.sings;
      sung[i] = ease(sung[i], share, m.dt, 0.04, 0.1);
      const wanted = Math.max((a + 2 * soft[i] + b) / 4, sung[i] * (0.62 + 0.3 * this.struck));
      level[i] = ease(level[i], wanted, m.dt, 0.03, 0.17);
    });
  }

  private weave(): void {
    const from = ((this.written + 1) % MOMENTS) * ACROSS;
    for (let i = 0; i < ACROSS; i++) this.rows.set([this.level[i], this.sung[i]], (from + i) * 2);
    this.onRow?.(this.rows, from * 2);
  }
}
