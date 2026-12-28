import type { MusicState } from '../music/tracker';

/** Seconds between two notes that may each set something off. Three bursts of light a second would be flashing. */
const APART = 0.4;

/** Tells when a new note or syllable begins, once for each. In a quick run it leaves out those that follow too soon. */
export class Notes {
  private before = 0;
  private since = APART;

  begins(m: Pick<MusicState, 'note' | 'dt'>): boolean {
    this.since += m.dt;
    const now = m.note > this.before + 0.15 && m.note > 0.3 && this.since >= APART;
    this.before = m.note;
    if (now) this.since = 0;
    return now;
  }
}

/** Voices keep to the middle of the range of `pitch`, so that part is spread out: its middle, and by how much. */
export const MIDDLE = 0.47;
export const SPREAD = 3.4;

/** Where a note stands, -1 for deep to 1 for high. */
export const heightOf = (pitch: number): number => Math.max(-1, Math.min(1, (pitch - MIDDLE) * SPREAD));
