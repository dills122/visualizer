import { SPECTRUM_BINS } from './types';

export const FLOOR = 0.001; // -60 dBFS: anything quieter is treated as silence
export const RELEASE_SECONDS = 12;
/** A kick is a jump of at least this many dB, in bass at least this loud next to the whole. */
const QUICK_JUMP = 3;
const CLEAR_JUMP = 2;
const KICK_SHARE = 0.2;
export const LOW_HZ = 30;
export const HIGH_HZ = 16000;

/** Tracks a recent peak, so quiet and loud masters both use the full 0..1 range. */
export class Peak {
  value = 0;
  constructor(private readonly decay: number) {}
  push(x: number): number {
    this.value = Math.max(x, this.value * this.decay);
    return this.value;
  }
}

/** How far a band has jumped, in dB. */
class Jump {
  private readonly recent: number[] = [];
  private readonly edge: number;
  private readonly span: number;
  constructor(hopRate: number) {
    this.edge = Math.round(0.05 * hopRate); // a hit takes about this long to fill the analysis window
    this.span = this.edge + Math.round(0.15 * hopRate);
  }
  /**
   * `quick` is the rise since 50 ms ago. `clear` is the rise above the loudest of the 150 ms before
   * that: two low notes beating together ripple quickly, but never rise above their last ripple.
   */
  push(amplitude: number): { quick: number; clear: number } {
    const now = 20 * Math.log10(Math.max(amplitude, FLOOR));
    this.recent.push(now);
    if (this.recent.length > this.span) this.recent.shift();
    const before = this.recent.slice(0, -this.edge);
    return {
      quick: now - Math.min(...this.recent.slice(-this.edge - 1)),
      clear: before.length > 0 ? now - Math.max(...before) : 0,
    };
  }
}

/** Reports the rising edge of a peak in an onset curve, once per hit. */
export class OnsetPicker {
  private mean = 0;
  private readonly peak: Peak;
  private wait = 0;
  private previous = 0;
  private wasSharp = true;
  constructor(private readonly hopRate: number, private readonly gapSeconds: number, decay: number, private readonly least = 0.02) {
    this.peak = new Peak(decay);
  }
  /** `sharp` is false while the band has not jumped enough to be a hit. */
  push(flux: number, sharp = true): number {
    const peak = this.peak.push(flux);
    const threshold = Math.max(this.mean * 1.8, peak * 0.3, this.least);
    this.mean += (flux - this.mean) / (this.hopRate * 1.2);
    this.wait--;
    const hit = this.wait <= 0 && sharp && flux > threshold && (flux > this.previous || !this.wasSharp);
    this.wasSharp = sharp;
    this.previous = flux;
    if (!hit) return 0;
    this.wait = Math.round(this.gapSeconds * this.hopRate);
    return Math.min(1, flux / peak);
  }
}

export interface BandFrame {
  level: number; bass: number; mid: number; high: number;
  /** Every hit in the bass, for music with a beat. */
  kick: number;
  /** Only the unmistakable ones, for music without. */
  clearKick: number;
  hat: number;
  spectrum: Float32Array;
  /** Onset strength across the whole range, for finding the tempo. */
  onset: number;
  /** Amplitudes before normalisation, for comparing sections of a song. */
  bassRaw: number; levelRaw: number;
}

export class BandAnalyzer {
  private readonly previous: Float32Array;
  private readonly peaks: { level: Peak; bass: Peak; mid: Peak; high: Peak; spectrum: Peak; bin: Peak };
  private readonly kicks: OnsetPicker;
  private readonly clearKicks: OnsetPicker;
  private readonly hats: OnsetPicker;
  private readonly bassJump: Jump;
  private readonly edges: number[];
  private heard = 0;

  /** `overlap` is how many times in a row the same sound is looked at. */
  constructor(private readonly binHz: number, private readonly binCount: number, hopRate: number, private readonly overlap = 0) {
    const decay = Math.exp(-1 / (RELEASE_SECONDS * hopRate));
    const peak = () => new Peak(decay);
    this.peaks = { level: peak(), bass: peak(), mid: peak(), high: peak(), spectrum: peak(), bin: peak() };
    this.kicks = new OnsetPicker(hopRate, 0.14, decay);
    this.clearKicks = new OnsetPicker(hopRate, 0.14, decay);
    this.hats = new OnsetPicker(hopRate, 0.07, decay);
    this.bassJump = new Jump(hopRate);
    this.previous = new Float32Array(binCount);
    this.edges = Array.from({ length: SPECTRUM_BINS + 1 }, (_, i) =>
      (LOW_HZ * (HIGH_HZ / LOW_HZ) ** (i / SPECTRUM_BINS)) / binHz);
  }

  /** `fresh` is the part of the sound to find hits in, where that is not all of it. */
  push(power: Float32Array, fresh = power): BandFrame {
    const bassRaw = this.amplitude(power, 30, 150);
    const midRaw = this.amplitude(power, 150, 2500);
    const highRaw = this.amplitude(power, 2500, 16000);
    const levelRaw = Math.hypot(bassRaw, midRaw, highRaw);
    const p = this.peaks;
    const loudest = p.level.push(levelRaw);
    // A band is never scaled up past -40 dB below the whole, so leakage is not mistaken for music.
    const share = loudest * 0.01;
    const rise = this.flux(fresh);
    // We may begin to listen in the middle of a song. What sounds already is no hit, though it would seem the greatest of
    // all, and none after it would match it for many seconds.
    const begun = this.heard++ >= this.overlap;
    const flux = begun ? rise : { low: 0, mid: 0, high: 0 };
    const jump = begun ? this.bassJump.push(bassRaw) : { quick: 0, clear: 0 };
    const weight = bassRaw / Math.max(loudest, FLOOR);
    const heavy = weight > KICK_SHARE;
    const loudness = Math.min(1, weight / 0.5);
    const attack = Math.min(1, Math.max(0, jump.quick / 3));
    return {
      level: normalise(levelRaw, loudest),
      bass: normalise(bassRaw, Math.max(p.bass.push(bassRaw), share)),
      mid: normalise(midRaw, Math.max(p.mid.push(midRaw), share)),
      high: normalise(highRaw, Math.max(p.high.push(highRaw), share)),
      kick: this.kicks.push(flux.low, heavy && jump.quick >= QUICK_JUMP) * loudness,
      clearKick: this.clearKicks.push(flux.low, heavy && jump.clear >= CLEAR_JUMP) * loudness,
      hat: this.hats.push(flux.high),
      spectrum: this.spectrum(power),
      onset: flux.low * 1.5 * attack + flux.mid + flux.high * 0.3,
      bassRaw,
      levelRaw,
    };
  }

  private bin(hz: number) {
    return Math.min(this.binCount - 1, Math.max(1, Math.round(hz / this.binHz)));
  }

  private amplitude(power: Float32Array, from: number, to: number): number {
    let sum = 0;
    for (let k = this.bin(from); k < this.bin(to); k++) sum += power[k];
    return Math.sqrt(sum);
  }

  /** Rise in log magnitude since the last hop, averaged over three ranges. */
  private flux(power: Float32Array) {
    let loudestBin = 0;
    for (let k = 1; k < this.binCount; k++) loudestBin = Math.max(loudestBin, power[k]);
    const reference = Math.max(this.peaks.bin.push(Math.sqrt(loudestBin)), FLOOR * 4);
    const ranges = { low: [this.bin(30), this.bin(150)], mid: [this.bin(150), this.bin(4000)], high: [this.bin(4000), this.bin(16000)] };
    const out = { low: 0, mid: 0, high: 0 };
    for (const name of ['low', 'mid', 'high'] as const) {
      const [from, to] = ranges[name];
      const gain = (name === 'low' ? 20 : name === 'mid' ? 200 : 1000) / reference;
      for (let k = from; k < to; k++) {
        const now = Math.log1p(gain * Math.max(0, Math.sqrt(power[k]) - FLOOR / 8));
        out[name] += Math.max(0, now - this.previous[k]);
        this.previous[k] = now;
      }
      out[name] /= to - from;
    }
    return out;
  }

  private spectrum(power: Float32Array): Float32Array {
    const out = new Float32Array(SPECTRUM_BINS);
    let top = 0;
    for (let i = 0; i < SPECTRUM_BINS; i++) {
      const from = this.edges[i];
      const to = this.edges[i + 1];
      let value: number;
      if (to - from < 1.5) {
        const centre = (from + to) / 2;
        const k = Math.floor(centre);
        value = Math.sqrt(power[k]) + (Math.sqrt(power[k + 1]) - Math.sqrt(power[k])) * (centre - k);
      } else {
        let sum = 0;
        for (let k = Math.floor(from); k < Math.min(this.binCount, to); k++) sum = Math.max(sum, power[k]);
        value = Math.sqrt(sum);
      }
      out[i] = value < FLOOR / 4 ? 0 : value * lift(((from + to) / 2) * this.binHz);
      top = Math.max(top, out[i]);
    }
    const reference = this.peaks.spectrum.push(top);
    for (let i = 0; i < SPECTRUM_BINS; i++) out[i] = normalise(out[i], reference) ** 0.7;
    return out;
  }
}

/** Music falls off with frequency. This lifts the top so that it is visible. */
export const lift = (hz: number): number => Math.sqrt(1 + hz / 300);

export function normalise(x: number, peak: number): number {
  if (x <= FLOOR) return 0;
  return Math.min(1, (x - FLOOR) / (Math.max(peak, FLOOR * 4) - FLOOR));
}
