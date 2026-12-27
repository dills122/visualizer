const RANGE_SECONDS = 45;
const SAMPLES_PER_SECOND = 10;
const SILENCE_DB = -60;
/** How much louder a drop is than the breakdown before it, and how far below everything its bass may sit, in dB. */
const DROP_LIFT = 3;
const BASS_BELOW = 10;
/** Seconds the rest of the sound may take to arrive after the bass. */
const DROP_WINDOW = 0.5;

const db = (amplitude: number) => Math.max(SILENCE_DB, 20 * Math.log10(amplitude + 1e-9));

/** Follows the shape of a song over tens of seconds: how full it is, and when it drops. */
export class SectionTracker {
  private smoothBass = 0;
  private smoothLevel = 0;
  private bassPeak = 0;
  private levelPeak = 0;
  private intensity = 0;
  private nextSample = -Infinity;
  private last = -Infinity;
  private lowSince = Infinity;
  private lastDrop = -Infinity;
  /** Loudness through the current breakdown, and the bass return being judged against it. */
  private quiet: number[] = [];
  private returned = { at: -Infinity, quiet: 0 };
  /** Fullness and bass, in dB, sampled ten times a second. */
  private fullness: number[] = [];
  private bass: number[] = [];

  reset(): void {
    Object.assign(this, new SectionTracker());
  }

  /** Move everything remembered along the clock. */
  shift(seconds: number): void {
    this.last += seconds;
    this.nextSample += seconds;
    this.lowSince += seconds;
    this.lastDrop += seconds;
    this.returned.at += seconds;
  }

  push(bassRaw: number, levelRaw: number, time: number): { intensity: number; drop: boolean } {
    const dt = Number.isFinite(this.last) ? Math.max(0, time - this.last) : 0;
    this.last = time;
    const k = 1 - Math.exp(-dt / 0.5);
    this.smoothBass += (bassRaw - this.smoothBass) * k;
    this.smoothLevel += (levelRaw - this.smoothLevel) * k;
    // Holds between kicks, so a groove reads as steady bass.
    this.bassPeak = Math.max(bassRaw, this.bassPeak * Math.exp(-dt / 0.35));
    this.levelPeak = Math.max(levelRaw, this.levelPeak * Math.exp(-dt / 0.35));

    if (time < this.nextSample) return { intensity: this.intensity, drop: false };
    this.nextSample = Math.max(this.nextSample + 1 / SAMPLES_PER_SECOND, time);

    const full = 0.6 * db(this.smoothBass) + 0.4 * db(this.smoothLevel);
    remember(this.fullness, full);
    remember(this.bass, db(this.bassPeak));

    const high = percentile(this.fullness, 0.9);
    const span = Math.max(14, high - percentile(this.fullness, 0.05));
    const target = db(this.smoothLevel) <= SILENCE_DB + 3 ? 0 : clamp(1 - (high - full) / span);
    this.intensity += (target - this.intensity) * 0.18;

    return { intensity: this.intensity, drop: this.dropped(time) };
  }

  /** A drop is bass returning after at least four seconds away, and lifting everything with it. */
  private dropped(time: number): boolean {
    const bass = this.bass[this.bass.length - 1];
    const level = db(this.levelPeak);
    const top = Math.max(...this.bass);
    if (bass < top - 9) {
      this.lowSince = Math.min(this.lowSince, time);
      remember(this.quiet, level);
    } else if (bass >= top - 4) {
      if (time - this.lowSince >= 4) this.returned = { at: time, quiet: percentile(this.quiet, 0.5) };
      this.lowSince = Infinity;
      this.quiet = [];
    }
    const lifted = level - this.returned.quiet >= DROP_LIFT && bass > level - BASS_BELOW;
    if (time - this.returned.at > DROP_WINDOW || !lifted || bass < -40 || time - this.lastDrop < 15) return false;
    this.lastDrop = time;
    this.returned.at = -Infinity;
    return true;
  }
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));

function remember(list: number[], value: number) {
  list.push(value);
  if (list.length > RANGE_SECONDS * SAMPLES_PER_SECOND) list.shift();
}

function percentile(values: number[], p: number): number {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(p * (sorted.length - 1))];
}
