import { PowerSpectrum } from './fft';

/** Seconds of sound that are looked at in one go. */
const PIECE = 0.046;
const BANDS = 16;
const LOW_HZ = 150;
const HIGH_HZ = 8000;
/** Seconds over which each band is smoothed, and over which its ups and downs are measured. */
const SMOOTH = 0.05;
const SPAN = 1.5;
/**
 * How far the bands swing, in dB, once something is heard, and below which nothing is. Fans and traffic measure 1.0 to
 * 1.4 at any level, since all noise ripples alike. Music measures 1.5 even when it is only 5 dB above them.
 */
const STIRRING = 1.45;
const STILL = 1.35;
/** Seconds of it that make music, since a door slams in less, and of nothing that end it. */
const SURE = 2.2;
const OVER = 2.5;
/** Microphones are far quieter than files, and the analyzer takes the quietest sounds for silence. */
const GAIN = 100;

/**
 * Tells music from the noise of a room. The level says little, since nobody knows how loud the room or the microphone
 * is. But noise goes on and on, while music changes: its notes and drums come and go in one band after another.
 */
export class Room {
  /** When something other than steady noise was first heard; null while there is none. */
  since: number | null = null;
  /** Whether it has gone on for long enough to be music. */
  music = false;

  private readonly spectrum: PowerSpectrum;
  private readonly piece: Float32Array;
  private readonly edges: number[];
  private readonly smooth = new Float32Array(BANDS);
  private readonly blend: number;
  private readonly span: number;
  /** The level of every band in dB, for as long as they are compared. */
  private recent: number[][] = [];
  private count = 0;
  private stillSince: number | null = null;
  private before = 0;
  private centred = 0;

  constructor(sampleRate: number) {
    const size = 2 ** Math.round(Math.log2(PIECE * sampleRate));
    this.spectrum = new PowerSpectrum(size);
    this.piece = new Float32Array(size);
    this.edges = Array.from({ length: BANDS + 1 }, (_, i) => Math.round((LOW_HZ * (HIGH_HZ / LOW_HZ) ** (i / BANDS) * size) / sampleRate));
    this.blend = 1 - Math.exp(-size / sampleRate / SMOOTH);
    this.span = Math.round((SPAN * sampleRate) / size);
  }

  /** Listens to a block that starts at `time`, and returns it as loud as a file and without any offset from zero. */
  hear(mono: Float32Array, time: number): Float32Array {
    const out = new Float32Array(mono.length);
    for (let i = 0; i < mono.length; i++) {
      // Whatever cannot be sound is damage, and would be remembered for ever.
      const heard = Math.abs(mono[i]) < 100 ? mono[i] : 0;
      this.centred = heard - this.before + 0.997 * this.centred;
      this.before = heard;
      this.piece[this.count++] = this.centred;
      out[i] = GAIN * this.centred;
      if (this.count === this.piece.length) {
        this.count = 0;
        this.judge(this.swing(), time);
      }
    }
    return out;
  }

  private judge(swing: number, time: number): void {
    if (this.music) {
      if (swing >= STILL) this.stillSince = null;
      else this.stillSince ??= time;
      if (this.stillSince === null || time - this.stillSince < OVER) return;
      this.music = false;
      this.since = this.stillSince = null;
    } else if (swing < STIRRING) {
      this.since = null;
    } else {
      this.since ??= time;
      this.music = time - this.since >= SURE;
    }
  }

  /** How far the average band has strayed from its own average lately, in dB. */
  private swing(): number {
    const power = this.spectrum.compute(this.piece, 0);
    this.recent.push(Array.from(this.smooth, (_, b) => {
      let sum = 0;
      for (let k = this.edges[b]; k < this.edges[b + 1]; k++) sum += power[k];
      this.smooth[b] += (sum - this.smooth[b]) * this.blend;
      return 10 * Math.log10(this.smooth[b] + 1e-13);
    }));
    if (this.recent.length > this.span) this.recent.shift();
    const n = this.recent.length;
    if (n < this.span / 3) return 0;
    let total = 0;
    for (let b = 0; b < BANDS; b++) {
      const mean = this.recent.reduce((sum, levels) => sum + levels[b], 0) / n;
      total += Math.sqrt(this.recent.reduce((sum, levels) => sum + (levels[b] - mean) ** 2, 0) / n);
    }
    return total / BANDS;
  }
}

/** Seconds in which an echo fades to about a third. */
const FADE = 0.043;
/** How much of what was just heard is taken for echo. More than there is, so that it never passes for something new. */
const DOUBT = 3;

/**
 * Takes away what lingers, and leaves what is new. A hit starts just as sharply in a room, but dies away so slowly
 * there that the next one hardly stands out.
 */
export class Echo {
  private readonly lingering: Float32Array;
  private readonly left: Float32Array;
  private readonly blend: number;
  private heard = 0;

  /** `overlap` is how many times in a row the same sound is looked at. */
  constructor(bins: number, hopRate: number, private readonly overlap: number) {
    this.lingering = new Float32Array(bins);
    this.left = new Float32Array(bins);
    this.blend = 1 - Math.exp(-1 / (FADE * hopRate));
  }

  remove(power: Float32Array): Float32Array {
    // We begin to listen in the middle of the music. What is there already is no hit, or none after it would match it.
    if (this.heard++ < this.overlap) {
      this.lingering.set(power);
      return this.left;
    }
    for (let k = 0; k < power.length; k++) {
      this.left[k] = Math.max(0, power[k] - DOUBT * this.lingering[k]);
      this.lingering[k] += (power[k] - this.lingering[k]) * this.blend;
    }
    return this.left;
  }
}
