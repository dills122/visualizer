import type { MusicState } from '../music/tracker';
import { uniform } from '../render/tsl';

/** Split off two strands of an existing trail, half a beat apart. All times
 * address the same four seconds of sound that the live strand already uses. */
export class BeatEcho {
  readonly half = uniform(0);
  readonly amount = uniform(0);
  private last = -1;
  private seconds = 0;

  reset(): void {
    this.amount.value = this.half.value = this.seconds = 0;
    this.last = -1;
  }

  update(m: Pick<MusicState, 'dt' | 'time' | 'bpm' | 'locked' | 'level'>): void {
    if (m.time < this.last || m.time - this.last > 0.25) this.reset();
    this.last = m.time;
    // A beat longer than a second would leave too little room for the tail.
    const locked = m.locked && m.level > 0.02 && Number.isFinite(m.bpm) && m.bpm >= 60;
    if (locked) {
      const half = 30 / m.bpm;
      // Ease small corrections so a wobble in the estimate can't shake the line.
      this.seconds += (half - this.seconds) * (this.seconds === 0 ? 1 : 1 - Math.exp(-m.dt / 0.15));
    }
    // Fold back into the live trail on lost lock. The tracker drops lock on a seek.
    const step = m.dt / 0.24;
    this.amount.value = Math.max(0, Math.min(1, this.amount.value + (locked ? step : -step)));
    if (!this.amount.value) this.seconds = 0;
    this.half.value = this.seconds * this.amount.value;
  }
}
