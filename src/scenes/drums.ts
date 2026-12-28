import type { MusicState } from '../music/tracker';

/** Seconds between two hits that may each set something off, so that a roll does not turn into flicker. */
const APART = 0.34;

/**
 * The snare. The kick pushes from the middle and the voice glides, so the snare does neither: it knocks things
 * sideways, first one way and then the other.
 */
export class Snares {
  private before = 0;
  private since = 9;
  private side = -1;

  /** 1 or -1, in turn, in the frame where a hit begins, and otherwise 0. */
  strikes(m: Pick<MusicState, 'snare' | 'dt'>): -1 | 0 | 1 {
    this.since = Math.min(9, this.since + m.dt);
    const now = m.snare > this.before + 0.15 && m.snare > 0.3 && this.since >= APART - 1e-6;
    this.before = m.snare;
    if (!now) return 0;
    this.since = 0;
    this.side = -this.side;
    return this.side as -1 | 1;
  }

  /** A knock to that side which springs back: 1 or -1 at the hit, and gone in a third of a second. */
  get jolt(): number {
    return this.side * Math.exp(-this.since * 9);
  }
}

/** Something that moves on by a step, like the hand of a station clock: nearly at once, but not from one frame to the next. */
export class Click {
  private owed = 0;

  owe(step: number): void {
    this.owed += step;
  }

  /** How far to go in this frame. */
  take(dt: number): number {
    const step = this.owed * (1 - Math.exp(-dt * 16));
    this.owed -= step;
    return step;
  }
}
