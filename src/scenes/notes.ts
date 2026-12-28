import type { MusicState } from '../music/tracker';

/** Tells when a new note or syllable is sung, for scenes that start something with each. */
export class Notes {
  /** Seconds since the last one, up to nine. */
  ago = 9;
  /** How strongly it was sung, 0..1, and how high. */
  strength = 0;
  pitch = 0.4;
  private last = 0;

  /** Whether one has just begun. Never more than about six a second. */
  hear(m: MusicState): boolean {
    this.ago = Math.min(9, this.ago + m.dt);
    const begun = m.note > this.last + 0.2 && this.ago > 0.15;
    this.last = m.note;
    if (!begun) return false;
    this.ago = 0;
    this.strength = Math.min(1, m.lead * 1.4);
    this.pitch = m.pitch;
    return true;
  }
}
