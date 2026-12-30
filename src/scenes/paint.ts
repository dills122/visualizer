import type { MusicState } from '../music/tracker';

/** Time the falls in Marble and the presses in Oils. A crowded beat is skipped, never played late. */
export class PaintRhythm {
  private beat: number | undefined;
  private kick = 0;
  private average = 0;
  private swelling = false;
  since = Infinity;

  constructor(private readonly spacing: number) {}

  strikes(m: Pick<MusicState, 'dt' | 'locked' | 'beatCount' | 'kick' | 'level'>, calm = 1): boolean {
    this.since += m.dt;
    const beat = this.beat !== undefined && m.beatCount > this.beat;
    const kick = m.kick > 0.3 && m.kick > this.kick + 0.15;
    const swelling = m.level > this.average + 0.12;
    const swell = swelling && !this.swelling;
    // Keep following the sound even while the last stroke is still spreading.
    this.beat = m.locked ? m.beatCount : undefined;
    this.kick = m.kick;
    this.swelling = swelling;
    this.average += (m.level - this.average) * (1 - Math.exp(-m.dt / 0.4));

    const hit = m.locked ? beat : kick || swell;
    const apart = m.locked ? this.spacing : this.spacing / calm;
    if (!hit || m.level <= 0.04 || this.since < apart - 1e-6) return false;
    this.since = 0;
    return true;
  }
}
