const SLOW_MS = 20;
const QUICK_MS = 17.6;
const PAUSE_MS = 250;

/**
 * Trades resolution for smoothness. Backs off quickly, recovers slowly, and learns what was too much.
 * If fewer pixels do not make frames any quicker, the display itself is the limit (30 fps on battery,
 * say), so it puts the resolution back and leaves it.
 */
export class QualityGovernor {
  private scale: number;
  private elapsed = 0;
  private frames = 0;
  private quickFor = 0;
  private patience = 5000;
  private raisedAgo = Infinity;
  private paused = false;
  /** Where lowering began, or last helped. */
  private trial: { scale: number; average: number } | null = null;
  /** Frame time the display is held to, once found; 0 until then. */
  private paced = 0;

  constructor(private readonly limits: { min: number; max: number }) {
    this.scale = limits.max;
  }

  /** Takes the time since the last frame and returns the resolution scale to use. */
  frame(dtMs: number): number {
    // One long frame is a hidden tab or a stall. Several in a row are a very slow machine.
    const long = dtMs > PAUSE_MS;
    const alone = long && !this.paused;
    this.paused = long;
    if (alone) return this.scale;
    this.elapsed += dtMs;
    this.frames++;
    if (this.elapsed < 1000) return this.scale;

    const average = this.elapsed / this.frames;
    this.raisedAgo += this.elapsed;
    if (average < this.paced * 0.92) this.paced = 0; // the display is faster than it was
    const quick = average < Math.max(QUICK_MS, this.paced * 1.05);
    this.quickFor = quick ? this.quickFor + this.elapsed : 0;
    this.elapsed = 0;
    this.frames = 0;

    if (average > Math.max(SLOW_MS, this.paced * 1.15)) {
      // If the last raise caused this, wait longer before trying again.
      if (this.raisedAgo < 4000) this.patience = Math.min(120_000, this.patience * 3);
      this.lower(average);
      return this.scale;
    }
    this.trial = null;
    if (this.quickFor >= this.patience && this.scale < this.limits.max) {
      this.quickFor = 0;
      this.raisedAgo = 0;
      this.set(this.scale * 1.12);
    }
    return this.scale;
  }

  private lower(average: number): void {
    const helped = !this.trial || average < this.trial.average * 0.93;
    if (helped) this.trial = { scale: this.scale, average };
    else if (this.scale <= this.trial!.scale * 0.6 || this.scale === this.limits.min) {
      this.paced = this.trial!.average;
      this.set(this.trial!.scale);
      this.trial = null;
      return;
    }
    this.set(this.scale * (helped ? Math.max(0.75, Math.sqrt(16.7 / average)) : 0.75));
  }

  private set(scale: number): void {
    this.scale = Math.round(Math.min(this.limits.max, Math.max(this.limits.min, scale)) * 100) / 100;
  }
}
