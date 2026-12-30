import { SPECTRUM_BINS } from '../audio/types';
import type { MusicState } from '../music/tracker';
import { ArchiveCircuit } from './archive-circuit';
import { Snares } from './drums';
import { Notes, heightOf } from './singer';

type Sound = Pick<MusicState,
  'dt' | 'level' | 'bass' | 'mid' | 'high' | 'spectrum' | 'hat' | 'snare' | 'kick' | 'lead' | 'note' | 'pitch' |
  'intensity' | 'locked' | 'bpm' | 'beatCount' | 'phrase' | 'phraseBeat' | 'drop'>;

export interface Tower {
  kind: 'memory' | 'capacitor' | 'processor' | 'transmitter' | 'dormant';
  readonly bin: number;
  band: number;
  charge: number;
  awake: number;
  x: number;
  z: number;
  width: number;
  seed: number;
  district: number;
  rest: number;
  floors: number;
  height: number;
  progress: number;
  wait: number;
  hold: number;
  light: number;
  voice: boolean;
  /** A packet of light that runs up this tower, then disappears above its roof. */
  pulse: number;
  /** How far apart the two plates on top are. */
  lift: number;
}

// Even at their closest, two five-cell islands leave one full pitch between the nearest centres.
export const PITCH = 1.39;
function foundations(): Tower[] {
  let seed = 420;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const towers: Tower[] = [];
  for (let d = 0; d < 25; d++) {
    const x = (d % 5 - 2) * 6 + 0.5 * Math.round(random() * 2 - 1);
    const z = (Math.floor(d / 5) - 2) * 6 + 0.5 * Math.round(random() * 2 - 1);
    const size = 0.4 + random() * 0.55;
    const wide = 1.12 + random() * 0.18;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      const distance = Math.hypot(i, j);
      if (distance && random() > size * (1.15 - 0.32 * distance)) continue;
      const own = random();
      const rest = 1 + Math.round((distance === 0 ? 9 : 8 * random() ** 2) * size);
      const trait = (own * 79) % 1;
      const kind = distance === 0 ? 'transmitter' : trait < 0.4 ? 'memory' : trait < 0.6 ? 'capacitor'
        : trait < 0.8 ? 'processor' : 'dormant';
      // A rotating square must fit inside its original footprint even at 45 degrees.
      const scale = kind === 'processor' ? 0.7 : kind === 'transmitter' ? 0.41 : 1;
      towers.push({
        // A stride coprime to 64 spreads the full spectrum across each group
        // of neighbours. Assign it once, before the camera sorts the towers.
        bin: (towers.length * 17) % SPECTRUM_BINS, band: 0,
        kind, charge: 0, awake: 0,
        x: (x + i) * PITCH, z: (z + j) * PITCH, width: scale * wide * (0.91 + 0.09 * own), seed: own, district: d,
        rest, floors: rest, height: rest, progress: rest, wait: 0, hold: 0, light: 0, voice: false, pulse: 2, lift: 0,
      });
    }
  }
  return towers;
}

// Visit the inner nine islands out of order so successive hits reach across the picture.
const INNER = [12, 6, 13, 16, 8, 11, 18, 7, 17];

// A soft crest, with no jump in speed as the plates leave the roof or settle back onto it.
const crest = (x: number) => Math.max(0, 1 - x * x) ** 2;

/** A short memory of the music. Heights are in floors, independent of the view. */
export class Skyline {
  readonly towers = foundations();
  readonly circuit = new ArchiveCircuit(this.towers);
  private readonly districts = new Float32Array(25).fill(1);
  private readonly notes = new Notes();
  private readonly snares = new Snares();
  private sweep = 2;
  private direction = 1;
  private snareStrength = 0;
  private averageLevel = 0;
  private syllable = 0;
  private lastBeat = 0;
  private lastKick = 0;
  private since = 1;
  private step = 0;

  /** Keep the beat-by-beat floor memory intact as the whole district recedes. */
  height(t: Tower): number {
    return t.height * this.districts[t.district];
  }

  private shapeDistricts(m: Sound, dt: number, motion: number): void {
    // The crest moves across a neighbourhood every eight beats. Without a
    // tempo, use the slower sequence of builds already driven by the sound.
    const section = m.locked ? Math.floor(m.phraseBeat / 8) : Math.floor(this.step / 4);
    // Offset each phrase so the same bars in a loop reach new districts.
    const angle = section * Math.PI / 2 + m.phrase * Math.PI / 4;
    const x = 1.4 * Math.cos(angle), z = 1.4 * Math.sin(angle);
    const depth = Math.min(1, m.level * 6) * (0.52 + 0.48 * m.intensity) * motion;
    const follow = 1 - Math.exp(-dt * (1.1 + m.drop));
    for (let d = 0; d < this.districts.length; d++) {
      const dx = d % 5 - 2 - x, dz = Math.floor(d / 5) - 2 - z;
      const crest = Math.max(0, 1 - (dx * dx + dz * dz) / 9);
      const target = 1 + depth * (0.78 * crest - 0.53 + 0.29 * m.drop);
      this.districts[d] += (target - this.districts[d]) * follow;
    }
  }

  update(m: Sound, motion: number): void {
    const dt = Math.min(0.1, m.dt);
    this.since += dt;
    const kick = m.kick > 0.3 && m.kick > this.lastKick + 0.15;
    const beat = m.locked && m.beatCount !== this.lastBeat;
    const note = this.notes.begins(m);
    const strike = this.snares.strikes(m);
    // Without a tempo, wait for a swell above the recent level. A sustained
    // chord keeps its glass lit without starting a clock of its own.
    const swell = !m.locked && this.since >= 1 && m.level > this.averageLevel + 0.14
      && m.note < 0.3 && m.hat < 0.3 && m.snare < 0.3;
    this.averageLevel += (m.level - this.averageLevel) * (1 - Math.exp(-dt / 0.4));
    const build = this.since >= 0.3 && m.level > 0.05 && (kick || beat || swell);
    // A kick just behind the beat belongs to the district that began rising.
    const late = kick && this.since < 0.15;
    const island = INNER[(this.step - Number(late)) % INNER.length];
    const echo = (this.step * 7 + 4) % 25;
    if (build) {
      this.since = 0;
      this.step++;
    }
    this.shapeDistricts(m, dt, motion);
    this.lastBeat = m.beatCount;
    this.lastKick = m.kick;

    // Pitch picks a column in the inner square. Give repeated notes different spires to write on.
    if (note) this.syllable = (this.syllable + 0.382) % 1;
    const column = 2 + Math.round(heightOf(m.pitch));
    const period = m.locked && m.bpm > 0 ? Math.max(0.32, Math.min(0.8, 60 / m.bpm)) : 0.55;
    const circuit = this.circuit;
    circuit.advance(dt, period, motion);
    const choice = Math.floor(m.mid * 5 + m.high * 7 + m.pitch * 9);
    if (kick) circuit.send(island, 'bass', choice, 0.65 + 0.35 * m.kick, 2);
    else if (build) circuit.send(island, 'mid', choice, 0.4 + 0.35 * m.mid + 0.25 * m.intensity);
    // One extra path on a strong downbeat, never repeated by a late kick.
    if (beat && m.phraseBeat % 4 === 0 && m.bass > 0.45) {
      circuit.send(12, 'bass', choice + this.step, 0.55 + 0.35 * m.bass, 1, 'diagonal');
    }
    if (note) circuit.send(column + 5 * (1 + Math.floor(this.syllable * 3)), 'melody', choice + column, 0.65 + m.lead * 0.35);
    // The snare travels across the islands in alternating directions.
    if (strike) {
      this.snareStrength = 0.35 + 0.65 * m.snare;
      circuit.send(strike > 0 ? 11 : 13, 'drums', choice + this.step, this.snareStrength * (0.78 + 0.22 * m.high));
      this.direction = strike;
      this.sweep = 0;
    }
    const advance = dt / Math.max(0.65, period * 1.6);
    this.sweep = Math.min(2, this.sweep + advance);
    const release = Math.exp(-dt * 9);
    const fade = Math.exp(-dt * 2.4);
    const ignite = 1 - Math.exp(-dt * 13);
    const step = dt * motion;
    const sink = 1 - Math.exp(-step * 0.65);
    const fill = 1 - Math.exp(-dt * 3.5);
    for (const t of this.towers) {
      // Hi-hats briefly catch the glass at the treble end of the spectrum.
      const band = m.spectrum[t.bin];
      t.band = t.bin >= SPECTRUM_BINS * 0.875 ? band + (1 - band) * m.hat * 0.38 * motion : band;
      if (t.kind === 'capacitor') {
        if (kick && m.kick > 0.5) t.charge *= 0.12;
        t.charge += (m.bass - t.charge) * fill;
      }
      const wake = Math.max(circuit.energy[t.district], t.light);
      t.awake += (wake - t.awake) * (wake > t.awake ? ignite : fill);
      const sings = note && t.district % 5 === column && (t.seed + this.syllable) % 1 < 0.2;
      if (t.kind === 'dormant' && circuit.landed[t.district] && t.floors === t.rest) {
        t.floors = t.rest + 3;
        t.hold = period * 3;
        t.pulse = 0;
      }
      if (sings || (build && (t.district === island || t.district === echo))) {
        const strength = sings ? 0.35 + 0.4 * m.pitch + 0.25 * m.lead : 0.15 + 0.48 * m.bass + 0.25 * m.intensity + 0.32 * m.drop;
        t.floors = Math.min(19, Math.max(t.floors + 2, t.rest + Math.round((4 + 10 * t.seed) * strength)));
        t.wait = sings ? 0 : t.seed * 0.21;
        // Leave time to subside before the beat returns here nine steps later, even on fast songs.
        t.hold = period * (4.2 + t.seed * 1.8);
        t.voice = sings;
        t.pulse = -0.22;
      }
      t.wait = Math.max(0, t.wait - dt);
      t.hold = Math.max(0, t.hold - dt);
      if (!t.hold) t.floors = t.rest;
      const gap = t.floors - t.progress;
      t.light = gap > 0.08 && !t.wait ? t.light + (1 - t.light) * ignite : t.light * fade;
      if (!t.wait) t.pulse = Math.min(2, t.pulse + advance);
      const crossing = 0.74 + this.direction * t.x * 0.024;
      const open = Math.max(crest((t.pulse - 1) / 0.44), crest((this.sweep - crossing) / 0.23) * 0.87 * this.snareStrength);
      // A new note or snare can arrive before the old one finishes. Let raised plates settle.
      t.lift = Math.max(t.lift * release, open * motion * Math.min(1, t.height / 4));
      if (t.wait) continue;
      // Lift one slab at a time, slowing briefly at each joint. Sink smoothly back into the mist.
      t.progress += gap > 0 ? Math.min(gap, step * (6 + 4 * t.seed)) : gap * sink;
      t.height = t.progress - Math.sin(t.progress * Math.PI * 2) * 0.11 * t.light;
    }
  }
}
