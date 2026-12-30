import type { MusicState } from '../music/tracker';
import { heightOf } from './singer';

/** The most magnets there ever are. */
export const POLES = 7;
const REACH = 6.5;

/** Each active magnet hears a slice of the spectrum. RMS keeps a single strong tone audible in a wide slice. */
export function poleLevel(spectrum: Float32Array, i: number, poles: number): number {
  const from = Math.floor(i * spectrum.length / poles);
  const to = Math.floor((i + 1) * spectrum.length / poles);
  let power = 0;
  for (let j = from; j < to; j++) power += spectrum[j] * spectrum[j];
  return Math.sqrt(power / (to - from));
}

/** The same number for the same mote every time, 0..1. */
const chance = (i: number, salt: number): number => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const ease = (dt: number, seconds: number): number => 1 - Math.exp(-dt / seconds);

/**
 * A few hundred charged motes round a handful of wandering magnets. Each mote is tied to one pitch, which decides how
 * large it is and how far from its magnet it stands, so a chord lights up a constellation.
 */
export class Constellation {
  /** For each mote: where it is, and how loud its pitch is, 0 to a little over 1. */
  readonly state: Float32Array;
  /** Where the magnets are, and how loud each part of the spectrum is. */
  readonly magnets = Array.from({ length: POLES }, () => [0, 0, 0, 0] as [number, number, number, number]);
  /** How many of them hold motes. */
  poles = 4;
  private readonly speed: Float32Array;
  private time = 0;
  private lastDrop = 0;

  constructor(readonly count: number) {
    this.state = new Float32Array(count * 4);
    this.speed = new Float32Array(count * 3);
    this.wander();
    for (let i = 0; i < count; i++) {
      const magnet = this.magnets[this.poleOf(i)];
      const [a, b] = [chance(i, 1) * Math.PI * 2, chance(i, 2) * 2 - 1];
      const r = this.standing(i, 0);
      this.state.set([magnet[0] + Math.cos(a) * Math.sqrt(1 - b * b) * r, magnet[1] + b * r, magnet[2] + Math.sin(a) * Math.sqrt(1 - b * b) * r, 0], i * 4);
    }
  }

  /** Which magnet holds a mote. */
  poleOf(i: number): number {
    return i % this.poles;
  }

  /** The pitch it listens to, 0..1. */
  pitchOf(i: number): number {
    // A golden turn keeps the pitches spread out even in the smaller constellation.
    return (i * 0.61803398875) % 1;
  }

  /** How far from its magnet it stands. */
  private standing(i: number, loud: number): number {
    return (0.62 + 0.75 * chance(i, 4) ** 1.5) * (1 + 0.95 * loud);
  }

  private wander(): void {
    const t = this.time;
    this.magnets.forEach((magnet, i) => {
      const r = i === 0 ? 0.35 : 1.15 + 0.17 * i;
      magnet[0] = Math.sin(t * (0.31 - i * 0.021) + i * 2.4) * r * 1.35;
      magnet[1] = Math.cos(t * (0.23 + i * 0.017) + i * 1.3) * r * 0.75;
      magnet[2] = Math.cos(t * (0.27 - i * 0.019) + i * 2.4) * r;
    });
  }

  /** `dt` is how far time goes on for the motes, which may be less than it does for the music. */
  step(m: Pick<MusicState, 'dt' | 'spectrum' | 'lead' | 'pitch' | 'drop' | 'intensity'>, dt: number): void {
    this.time = (this.time + dt * (0.7 + 0.6 * m.intensity)) % 100000;
    this.wander();
    const sings = Math.min(1, m.lead * 1.5);
    const tune = (heightOf(m.pitch) + 1) / 2;
    const burst = m.drop > this.lastDrop + 0.3 ? 5 : 0;
    this.lastDrop = m.drop;
    const [up, down, drag] = [ease(m.dt, 0.05), ease(m.dt, 0.3), Math.exp(-dt * 3.2)];
    this.magnets.forEach((magnet, i) => {
      const heard = i < this.poles ? poleLevel(m.spectrum, i, this.poles) : 0;
      magnet[3] += (heard - magnet[3]) * ease(m.dt, 0.18);
    });
    for (let i = 0; i < this.count; i++) {
      const [s, v] = [i * 4, i * 3];
      const own = this.pitchOf(i);
      const near = (own - tune) / 0.085;
      const wanted = Math.min(1.25, m.spectrum[Math.floor(own * m.spectrum.length)] ** 1.5 + sings * 1.15 * Math.exp(-near * near));
      this.state[s + 3] += (wanted - this.state[s + 3]) * (wanted > this.state[s + 3] ? up : down);
      if (dt <= 0) continue;
      const pole = this.poleOf(i);
      const magnet = this.magnets[pole];
      const [x, y, z] = [this.state[s] - magnet[0], this.state[s + 1] - magnet[1], this.state[s + 2] - magnet[2]];
      const r = Math.max(0.05, Math.hypot(x, y, z));
      // A stiff spring holds it at its distance, and it circles its magnet's axis meanwhile.
      const pull = Math.max(-24, Math.min(24, (this.standing(i, this.state[s + 3]) - r) * 15));
      const [ax, ay, az] = [Math.sin(pole * 2.4), Math.cos(pole * 1.7), Math.sin(pole * 1.1 + 1)];
      const turn = (0.8 + chance(i, 5) * 1.3) / Math.max(0.6, r);
      const wave = this.time * 0.6 + own * 9;
      const force = [
        (x / r) * pull + (ay * z - az * y) * turn + Math.sin(y * 1.7 + wave) * 0.5,
        (y / r) * pull + (az * x - ax * z) * turn + Math.sin(z * 1.9 + wave) * 0.5,
        (z / r) * pull + (ax * y - ay * x) * turn + Math.sin(x * 1.8 + wave) * 0.5,
      ];
      const thrown = burst * (0.4 + chance(i, 6));
      const from = [x / r, y / r, z / r];
      for (let k = 0; k < 3; k++) {
        this.speed[v + k] = (this.speed[v + k] + force[k] * dt + from[k] * thrown) * drag;
        this.state[s + k] += this.speed[v + k] * dt;
      }
      const far = Math.hypot(this.state[s], this.state[s + 1], this.state[s + 2]);
      if (far > REACH) for (let k = 0; k < 3; k++) this.state[s + k] *= REACH / far;
    }
  }
}

/** What there is to draw. A style is how much of each it wears. */
export const LAYERS = ['dust', 'mote', 'tail', 'ray', 'ball', 'sun', 'glass', 'wire', 'paper', 'fog', 'ground'] as const;
export type Layer = (typeof LAYERS)[number];
export interface Style { name: string; wears: Partial<Record<Layer, number>> }

export const STYLES: readonly Style[] = [
  { name: 'dust', wears: { dust: 1, fog: 0.25 } },
  { name: 'motes', wears: { mote: 1, tail: 1, ball: 1, fog: 1 } },
  { name: 'glass', wears: { glass: 1, mote: 0.45, ball: 1, fog: 0.7 } },
  { name: 'rays', wears: { ray: 1, mote: 0.6, ball: 1, fog: 0.9 } },
  { name: 'paper', wears: { paper: 1, ground: 1 } },
  { name: 'suns', wears: { sun: 1, mote: 0.3, tail: 0.35, fog: 0.4 } },
  { name: 'wire', wears: { wire: 1, mote: 0.35, ball: 0.6, fog: 0.5 } },
];

/** Seconds that a style is worn at least, and at most: some music has no beat to count phrases by. */
const SOONEST = 5;
const LATEST = 24;

/** Another style for every phrase. One is taken off while the next is put on. */
export class Wardrobe {
  style: Style = STYLES[0];
  readonly weight = Object.fromEntries(LAYERS.map((l) => [l, 0])) as Record<Layer, number>;
  private readonly halfway = Object.fromEntries(LAYERS.map((l) => [l, 0])) as Record<Layer, number>;
  private phrase: number | null = null;
  private index = 0;
  private worn = 0;

  private chosen(): Style {
    return STYLES[((this.index % STYLES.length) + STYLES.length) % STYLES.length];
  }

  step(m: Pick<MusicState, 'dt' | 'phrase' | 'drop'>): void {
    const first = this.phrase === null;
    this.worn += m.dt;
    if (first) this.index = m.phrase;
    else if ((m.phrase !== this.phrase && this.worn > SOONEST) || this.worn > LATEST) this.index++;
    if (first || this.style !== this.chosen()) this.worn = 0;
    this.phrase = m.phrase;
    this.style = this.chosen();
    for (const layer of LAYERS) {
      const wanted = this.style.wears[layer] ?? 0;
      const seconds = layer === 'ground' ? 1.1 : 0.65 - 0.4 * m.drop;
      if (first) this.halfway[layer] = this.weight[layer] = wanted;
      // Eased twice, so that it sets off gently as well as arriving gently.
      this.halfway[layer] += (wanted - this.halfway[layer]) * ease(m.dt, seconds);
      this.weight[layer] += (this.halfway[layer] - this.weight[layer]) * ease(m.dt, seconds);
      if (wanted === 0 && this.weight[layer] < 0.002) this.weight[layer] = 0;
    }
  }
}

/** Beats at which something large is decided are at least this far apart. */
const BETWEEN = 1.9;

/** The few large things that beats decide. None of them is a change of brightness. */
export class Moods {
  poles = 4;
  /** Where the camera wants to stand: round, up, and how near. */
  stand = { round: 0, up: 0.35, near: 1 };
  /** How fast time goes for the motes: 1, slower for a spell, or for a moment hardly at all. */
  pace = 1;
  /** Goes up with every decision. */
  decisions = 0;
  private since = 0;
  private before = 0;
  private spell: { pace: number; left: number } = { pace: 1, left: 0 };

  step(m: Pick<MusicState, 'dt' | 'beatPulse' | 'drop'>): void {
    this.since += m.dt;
    this.spell.left -= m.dt;
    const begins = m.beatPulse > 0.6 && this.before <= 0.6;
    this.before = m.beatPulse;
    if (begins && this.since >= BETWEEN) {
      this.since = 0;
      this.decide(this.decisions++);
    }
    const wanted = this.spell.left > 0 && m.drop < 0.5 ? this.spell.pace : 1;
    this.pace += (wanted - this.pace) * ease(m.dt, 0.16);
  }

  private decide(n: number): void {
    const luck = chance(n, 7);
    switch (n % 6) {
      case 0: this.stand = { ...this.stand, round: this.stand.round + (luck > 0.5 ? 1 : -1) * (0.7 + luck) }; break;
      case 1: this.poles = 3 + Math.floor(chance(n, 8) * (POLES - 2)); break;
      case 2: this.stand = { ...this.stand, near: 0.78 + 0.45 * luck }; break;
      case 3: this.spell = { pace: 0.3, left: 3 }; break; // slow motion
      case 4: this.stand = { ...this.stand, up: luck * 1.5 - 0.5 }; break;
      // The moment stands still, and only the camera flies on round it.
      default: this.spell = { pace: 0.015, left: 1.7 }; this.stand = { ...this.stand, round: this.stand.round + 1.6 };
    }
  }
}
