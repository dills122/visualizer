import { TONES, TONE_PARTS } from '../audio/types';
import type { MusicState } from '../music/tracker';

const OCTAVES = Math.log2(16000 / 30);
/** Where the lowest note that can be sung lies on the scale of the tones, and how much of it the tune spans. */
const LOWEST_SUNG = Math.log2(98 / 30) / OCTAVES;
const SUNG_RANGE = 3.5 / OCTAVES;
/** Octaves from the lowest tone up to the first C. */
const TO_C = Math.log2(32.703 / 30);
/** Below the first of these, all the sound comes from the middle, and above the second it has two sides. */
const NARROW = 0.04;
const WIDE = 0.12;
const OVERTONES = 6;

/** How high a sung pitch is on the scale of the tones. */
export const amongTones = (pitch: number, overtone = 1): number => LOWEST_SUNG + SUNG_RANGE * pitch + Math.log2(overtone) / OCTAVES;

/** Height on the stage, -1..1, for a tone. The lower half of the scale, where most music is, gets more of the room. */
export const heightOnStage = (tone: number): number => 1.8 * Math.max(0, tone) ** 0.85 - 0.9;

/**
 * Gives every tone its place on a stage: high notes high, and each instrument where it stands between the speakers.
 * When all of it comes from the middle, as from an old record or a microphone, the notes of the octave stand side by side.
 */
export class Seats {
  /** For each tone: across and up, both -1..1, then how loud, and how wide. */
  readonly places = new Float32Array(TONES * 4);
  /** Where the singer stands, -1..1. */
  singer = 0;
  /** How far to the side the outermost instruments stand, before they are spread over the whole stage. */
  private reach = 0.3;
  private two = 1;

  /** How far to that side a sound stands on the whole stage, -1..1. It is 0 while all of them come from the middle. */
  side(place: number): number {
    return Math.max(-1, Math.min(1, place / Math.max(this.reach, NARROW))) * this.two;
  }

  seat({ dt, tones, lead, pitch }: Pick<MusicState, 'dt' | 'tones' | 'lead' | 'pitch'>): void {
    let loud = 0;
    let far = 0;
    for (let i = 0; i < TONES; i++) {
      const [, level, place] = tones.subarray(i * TONE_PARTS);
      loud += level;
      far += level * Math.abs(place) ** 4; // the few that stand outside count, not the many in the middle
    }
    if (loud > 0) {
      const now = (far / loud) ** 0.25;
      this.reach += (now - this.reach) * (1 - Math.exp(-dt / (now > this.reach ? 1.2 : 5)));
      const sides = Math.min(1, Math.max(0, (this.reach - NARROW) / (WIDE - NARROW)));
      this.two += (sides - this.two) * (1 - Math.exp(-dt / 0.8));
    }
    let voice = 0;
    let stands = 0;
    for (let i = 0; i < TONES; i++) {
      const [tone, level, place, width] = tones.subarray(i * TONE_PARTS);
      const x = this.side(place) + noteAcross(tone) * (1 - this.two);
      this.places.set([x, heightOnStage(tone), level, width], i * 4);
      for (let n = 1; n <= OVERTONES; n++) {
        if (Math.abs(tone - amongTones(pitch, n)) > 0.006) continue;
        voice += level;
        stands += level * x;
      }
    }
    if (voice > 0) this.singer += (stands / voice - this.singer) * (1 - Math.exp((-dt * lead) / 0.6));
  }
}

function noteAcross(tone: number): number {
  const octaves = tone * OCTAVES - TO_C + 1;
  return (octaves - Math.floor(octaves)) * 1.7 - 0.85;
}
