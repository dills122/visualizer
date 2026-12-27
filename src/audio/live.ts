import { Analyzer } from './analyzer';
import type { FeatureFrame } from './types';

/** Runs an analyzer against a real clock, through skipped calls, pauses and stalls. */
export class LiveAnalyzer {
  private analyzer: Analyzer | null = null;
  private held = false;
  private waiting = false;
  /** Clock time at the end of the last block that was not silence. */
  private soundUntil = 0;

  constructor(private readonly sampleRate: number) {}

  /** The music jumped: forget it. */
  reset(): void {
    this.analyzer = null;
  }

  /** The music stopped, and will carry on from the same place. */
  hold(): void {
    this.held = true;
    this.waiting = false;
  }

  /** The music is about to carry on. Analysis starts again with the first sound. */
  release(): void {
    this.waiting = this.held;
  }

  /** `time` is the clock time of the first sample. */
  process(mono: Float32Array, time: number): FeatureFrame[] {
    const loud = mono.some((v) => v !== 0);
    if (this.held) {
      if (!this.waiting || !loud) return [];
      this.held = false;
      this.analyzer?.resume(time, time - this.soundUntil);
    }
    if (loud) this.soundUntil = time + mono.length / this.sampleRate;
    // The browser may skip calls while nothing is playing. Counting samples would then run
    // behind the clock and every hit would show late, so start again whenever they disagree.
    if (!this.analyzer || Math.abs(this.analyzer.now - time) > 0.005) {
      this.analyzer = new Analyzer(this.sampleRate, time);
    }
    return this.analyzer.push(mono);
  }
}
