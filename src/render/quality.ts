const SLOW_MS = 20;
const QUICK_MS = 17.6;
const PAUSE_MS = 250;

/** Trades resolution for smoothness. Backs off quickly, recovers slowly, and learns what was too much. */
export class QualityGovernor {
  private scale: number;
  private elapsed = 0;
  private frames = 0;
  private quickFor = 0;
  private patience = 5000;
  private raisedAgo = Infinity;
  private paused = false;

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
    this.quickFor = average < QUICK_MS ? this.quickFor + this.elapsed : 0;
    this.elapsed = 0;
    this.frames = 0;

    if (average > SLOW_MS) {
      // If the last raise caused this, wait longer before trying again.
      if (this.raisedAgo < 4000) this.patience = Math.min(120_000, this.patience * 3);
      this.set(this.scale * Math.max(0.75, Math.sqrt(16.7 / average)));
    } else if (this.quickFor >= this.patience && this.scale < this.limits.max) {
      this.quickFor = 0;
      this.raisedAgo = 0;
      this.set(this.scale * 1.12);
    }
    return this.scale;
  }

  private set(scale: number): void {
    this.scale = Math.round(Math.min(this.limits.max, Math.max(this.limits.min, scale)) * 100) / 100;
  }
}
