import type { MusicState } from '../music/tracker';
import { heightOf } from './singer';

/** How fast falling water gains speed. Slower than real, so that the fountain looks as tall as a house. */
export const GRAVITY = 5.2;

/** The speed that throws water to a height, and the seconds until it lands again. */
export const speedTo = (height: number): number => Math.sqrt(2 * GRAVITY * height);
export const flightOf = (speed: number): number => (2 * speed) / GRAVITY;

export interface Ring {
  radius: number;
  /** How high its water usually goes when its part of the sound is loud. */
  top: number;
  /** Its part of the spectrum. */
  from: number;
  to: number;
  /** How many jets stand in it when all of them play. */
  jets: number;
  /** Its share of all the water. */
  share: number;
}

/** Low in the middle, high at the rim. */
export const RINGS: readonly Ring[] = [
  { radius: 0.3, top: 3, from: 0, to: 6, jets: 7, share: 0.19 },
  { radius: 0.85, top: 2.35, from: 6, to: 13, jets: 12, share: 0.18 },
  { radius: 1.4, top: 1.95, from: 13, to: 21, jets: 16, share: 0.17 },
  { radius: 1.95, top: 1.75, from: 21, to: 30, jets: 22, share: 0.16 },
  { radius: 2.5, top: 1.4, from: 30, to: 40, jets: 28, share: 0.15 },
  { radius: 3.05, top: 1.1, from: 40, to: 52, jets: 36, share: 0.15 },
];
/** No jet goes further beyond its usual height than this. */
const BURST = 1.7;

/** Seconds over which a ring gets used to how loud its part of the sound is. */
const USED = 5;

/** A drop opens one set of nozzles. Keep their pressure and bearing fixed until the spray
 * has landed, even as the track changes underneath it. The camera follows the flight. */
export class Eruption {
  age = 9;
  power = 0;
  angle = 0;
  lift = 0;
  private lastDrop = 0;

  step(m: Pick<MusicState, 'dt' | 'drop' | 'bass' | 'kick'>, bearing: number): void {
    if (m.drop > this.lastDrop + 0.3) {
      this.age = 0;
      this.power = Math.min(1, 0.35 + 0.5 * m.bass + 0.35 * m.kick);
      this.angle = bearing;
    } else {
      this.age = Math.min(9, this.age + m.dt);
    }
    this.lastDrop = m.drop;
    const rising = this.age < 2;
    this.lift += ((rising ? 1 : 0) - this.lift) * (1 - Math.exp(-m.dt / (rising ? 0.42 : 0.95)));
  }
}

/** How hard the water is pushed into each ring. Loud is what is louder than of late, so that a quiet song dances too. */
export class Pressure {
  /** The speed at which water leaves each ring. */
  readonly speeds = new Float32Array(RINGS.length);
  private readonly usual = RINGS.map(() => 0.12);
  private readonly open = RINGS.map(() => 0);

  step(m: Pick<MusicState, 'dt' | 'spectrum' | 'kick' | 'intensity' | 'drop'>): void {
    RINGS.forEach(({ from, to, top }, ring) => {
      let loud = 0;
      for (let i = from; i < to; i++) loud += m.spectrum[i] / (to - from);
      this.usual[ring] += (loud - this.usual[ring]) * (1 - Math.exp(-m.dt / USED));
      const against = loud / (this.usual[ring] * 1.9 + 0.06);
      const kick = ring < 2 ? m.kick * (0.55 - 0.25 * ring) : 0;
      // Treble gives the rim a little extra lift without raising its usual pressure or moving the centre.
      let rim = 0;
      if (ring === RINGS.length - 1) {
        for (let i = to; i < m.spectrum.length; i++) rim += m.spectrum[i];
        rim *= 0.32 / (m.spectrum.length - to);
      }
      const wanted = Math.min(1.15, against ** 1.9 + kick + rim) * (0.6 + 0.4 * m.intensity);
      const now = this.open[ring];
      this.open[ring] = now + (wanted - now) * (1 - Math.exp(-m.dt / (wanted > now ? 0.022 : 0.16)));
      // At a drop the middle takes nearly all of it, for the first second or so.
      const geyser = Math.max(0, m.drop - 0.45) / 0.55;
      const height = top * Math.min(BURST, 0.035 + this.open[ring] + geyser * (ring === 0 ? BURST : 0.35));
      this.speeds[ring] = speedTo(height);
    });
  }
}

export interface Pattern {
  name: string;
  /** Jets that play at the same time in each ring; 0 for all of them. */
  arms: number;
  /** Turns a minute, and whether every other arm turns the other way. */
  turns: number;
  mirrored: boolean;
  /** How far each ring is turned against the one inside it, which bends the arms into spirals. */
  lag: number;
  /** How wide each arm is spread, as a sheet of water. */
  fan: number;
  /** Heights that go up and down round the ring this many times, and how deeply. */
  petals: number;
  depth: number;
  /** Outward, or inward below zero, as a share of the speed upward. */
  lean: number;
  /** How far the arms wave to and fro. */
  sway: number;
}

const usual = { arms: 0, turns: 2, mirrored: false, lag: 0, fan: 0, petals: 1, depth: 0, lean: 0.03, sway: 0 };
export const PATTERNS: readonly Pattern[] = [
  { ...usual, name: 'crown', lean: 0.09 },
  { ...usual, name: 'wings', arms: 2, turns: 9, fan: 0.5, lag: 0.12, lean: 0.05 },
  { ...usual, name: 'rose', turns: 3, petals: 5, depth: 0.85, lean: 0.12 },
  { ...usual, name: 'spiral', arms: 3, turns: 11, lag: 0.55, fan: 0.16 },
  { ...usual, name: 'sectors', turns: 8, petals: 3, depth: 1, lean: -0.1 },
  { ...usual, name: 'starfish', arms: 5, turns: 1.5, fan: 0.14, sway: 0.7, lag: 0.1 },
  { ...usual, name: 'twins', arms: 4, turns: 7, mirrored: true, lag: 0.5, fan: 0.12, lean: -0.04 },
  { ...usual, name: 'sweep', arms: 1, turns: 14, fan: 0.9, lag: 0.3, lean: 0.06 },
];

/** Which jets play: another pattern for every phrase. */
export class Programme {
  pattern: Pattern = PATTERNS[0];
  /** How far it has turned. */
  turned = 0;
  private phrase: number | null = null;

  step(m: Pick<MusicState, 'dt' | 'phrase' | 'intensity'>, motion = 1): void {
    if (m.phrase !== this.phrase) {
      this.phrase = m.phrase;
      this.pattern = PATTERNS[((m.phrase % PATTERNS.length) + PATTERNS.length) % PATTERNS.length];
    }
    this.turned = (this.turned + ((m.dt * this.pattern.turns * Math.PI * 2) / 60) * (0.5 + m.intensity) * motion) % (Math.PI * 2);
  }
}

/** What is remembered of every moment: a column for each ring, then three for the pattern, then the singer. */
export const COLUMNS = RINGS.length + 4;

/** How high the singer's jet stands for a note. */
export const tuneTop = (pitch: number): number => 2.5 + 1.45 * heightOf(pitch);
