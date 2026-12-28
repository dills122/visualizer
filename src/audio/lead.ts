import { FLOOR, OnsetPicker, Peak, RELEASE_SECONDS, normalise } from './bands';

/** Where voices and melodies are looked for: above the boom of a kick, and up to their brightest overtones. */
const FROM_HZ = 200;
const TO_HZ = 4500;
/** The notes a tune may be on, and how many steps to the octave they are told apart by. */
const LOWEST_NOTE = 98;
const OCTAVES = 3.5;
const STEPS = 24;
const OVERTONES = 8;
/** A tone is compared with this many bins to either side of it. */
const NEAR = 12;
/** How much of a tone that goes on and on is taken for background, and the seconds that takes. */
const BACKGROUND = 0.75;
const SETTLE = 3;
/** Rise of a tone, in log magnitude, that may be chance. */
const MARGIN = 0.4;
/** A tune is never scaled up past this share of the loudest sound, so drums alone do not pass for one. */
const LEAST_SHARE = 0.35;
/** A snare or a clap bursts out in nearly all of these bands at once. A hi-hat is missing from the lower ones. */
const BURST_FROM = 500;
const BURST_TO = 9000;
const BURST_BANDS = 16;
const MAY_BE_MISSING = 4;
/** The least that a band counts for, as a share of the loudest sound. */
const BURST_SHARE = 0.01;

export interface LeadFrame {
  /** How strongly something sings, 0..1. */
  lead: number;
  /** Strength of a note or syllable that starts in this frame, or 0. */
  note: number;
  snare: number;
  /** Height of the tune, 0..1 over three and a half octaves from a low man's voice up. Kept while nothing sings. */
  pitch: number;
}

/**
 * Finds what sings: a voice, or the instrument that has the tune. It stands out from the drums by having a pitch,
 * and from the chords behind it by moving.
 */
export class LeadFinder {
  private readonly from: number;
  private readonly to: number;
  private readonly front: Float32Array;
  private readonly behind: Float32Array;
  private readonly near = new Float32Array(2 * NEAR + 1);
  private readonly settle: number;
  /** Log magnitudes of the last few frames, back to one that shares no sound with the newest. */
  private readonly tones: Float32Array[];
  private readonly rises: Float32Array;
  private readonly edges: number[];
  private readonly bands: Float32Array[];
  private readonly bandPeaks: Peak[];
  private readonly peaks: { level: Peak; lead: Peak; tone: Peak };
  private readonly notes: OnsetPicker;
  private readonly snares: OnsetPicker;
  private pitch = 0.4;
  private count = 0;

  /** `overlap` is how many times in a row the same sound is looked at. */
  constructor(private readonly binHz: number, bins: number, hopRate: number, private readonly overlap: number) {
    this.from = Math.round(FROM_HZ / binHz);
    this.to = Math.min(bins - NEAR - 1, Math.round(TO_HZ / binHz));
    this.front = new Float32Array(bins);
    this.behind = new Float32Array(bins);
    this.settle = 1 - Math.exp(-1 / (SETTLE * hopRate));
    this.tones = Array.from({ length: overlap + 1 }, () => new Float32Array(bins));
    this.rises = new Float32Array(this.to - this.from);
    this.edges = Array.from({ length: BURST_BANDS + 1 }, (_, i) => Math.round((BURST_FROM * (BURST_TO / BURST_FROM) ** (i / BURST_BANDS)) / binHz));
    this.bands = Array.from({ length: overlap + 1 }, () => new Float32Array(BURST_BANDS));
    const decay = Math.exp(-1 / (RELEASE_SECONDS * hopRate));
    const peak = () => new Peak(decay);
    this.bandPeaks = Array.from({ length: BURST_BANDS }, peak);
    this.peaks = { level: peak(), lead: peak(), tone: peak() };
    this.notes = new OnsetPicker(hopRate, 0.09, decay, 0.02);
    this.snares = new OnsetPicker(hopRate, 0.12, decay, 0.2);
  }

  /** `level` is the loudness of the whole. `fresh` is the part of the sound to find beginnings in, where that is not all of it. */
  push(power: Float32Array, level: number, fresh = power): LeadFrame {
    const strength = this.separate(power);
    const loudest = this.peaks.level.push(level);
    const lead = normalise(strength, Math.max(this.peaks.lead.push(strength), loudest * LEAST_SHARE));
    if (lead > 0.15) this.pitch = this.tune() ?? this.pitch;
    const note = this.notes.push(this.newTones(fresh));
    const snare = this.snares.push(this.burst(fresh, loudest));
    this.count++;
    return { lead, note: lead > 0.05 ? note : 0, snare, pitch: this.pitch };
  }

  /** Leaves in `front` the tones that have not been there all along, and says how strong they are together. */
  private separate(power: Float32Array): number {
    const { near, front, behind, binHz } = this;
    let sum = 0;
    let gap = 0;
    for (let k = this.from; k < this.to; k++) {
      // Drums fill the gaps between tones just as much as the tones. The gaps change little from one bin to the next.
      if ((k - this.from) % 3 === 0) {
        for (let n = 0; n < near.length; n++) near[n] = power[Math.max(1, k + 1 - NEAR + n)];
        gap = Math.sqrt(near.sort()[NEAR]);
      }
      const tone = Math.max(0, Math.sqrt(power[k]) - gap);
      front[k] = Math.max(0, tone - BACKGROUND * behind[k]) * Math.sqrt(1 + (k * binHz) / 600);
      behind[k] += (tone - behind[k]) * this.settle;
      sum += front[k] * front[k];
    }
    return Math.sqrt(sum);
  }

  /** How much single tones have risen, beyond what everything around them has. */
  private newTones(power: Float32Array): number {
    const { from, to, rises } = this;
    const now = this.tones[this.count % this.tones.length];
    const before = this.tones[(this.count + 1) % this.tones.length];
    let top = 0;
    for (let k = from; k < to; k++) top = Math.max(top, power[k]);
    const gain = 100 / Math.max(this.peaks.tone.push(Math.sqrt(top)), FLOOR * 4);
    for (let k = from - 1; k <= to; k++) now[k] = Math.log1p(gain * Math.sqrt(power[k]));
    if (this.count < this.overlap) return 0;
    // A voice trembles by a bin or so, which makes no new note.
    for (let k = from; k < to; k++) rises[k - from] = now[k] - Math.max(before[k - 1], before[k], before[k + 1]);
    let sum = 0;
    for (let i = 0; i < rises.length; i += 6) {
      const around = rises.slice(Math.max(0, i - NEAR), i + NEAR).sort();
      const usual = Math.max(0, around[around.length >> 1]) + MARGIN;
      for (let j = i; j < Math.min(rises.length, i + 6); j++) sum += Math.max(0, rises[j] - usual);
    }
    return sum / rises.length;
  }

  /** How much nearly every band has risen, next to the most each has held lately. */
  private burst(power: Float32Array, loudest: number): number {
    const now = this.bands[this.count % this.bands.length];
    const before = this.bands[(this.count + 1) % this.bands.length];
    const rises = new Float32Array(BURST_BANDS);
    for (let b = 0; b < BURST_BANDS; b++) {
      let sum = 0;
      for (let k = this.edges[b]; k < this.edges[b + 1]; k++) sum += power[k];
      now[b] = Math.sqrt(sum);
      rises[b] = (now[b] - before[b]) / Math.max(this.bandPeaks[b].push(now[b]), loudest * BURST_SHARE, FLOOR);
    }
    return this.count < this.overlap ? 0 : Math.max(0, rises.sort()[MAY_BE_MISSING]);
  }

  /** The note whose overtones hold the most of what sings, or null if there is none. */
  private tune(): number | null {
    let best = 0;
    let at = 0;
    const count = Math.round(OCTAVES * STEPS);
    for (let i = 0; i <= count; i++) {
      const hz = LOWEST_NOTE * 2 ** (i / STEPS);
      let sum = 0;
      // If there is something halfway between two overtones, this is not the note but the one an octave below it.
      for (let h = 1; h <= OVERTONES; h++) sum += (this.sounding(h * hz) - 0.5 * this.sounding((h - 0.5) * hz)) * 0.84 ** (h - 1);
      if (sum > best) [best, at] = [sum, i];
    }
    return best > 0 ? at / count : null;
  }

  private sounding(hz: number): number {
    const x = hz / this.binHz;
    const k = Math.floor(x);
    if (k < this.from || k + 1 >= this.to) return 0;
    return Math.sqrt(this.front[k] + (this.front[k + 1] - this.front[k]) * (x - k));
  }
}
