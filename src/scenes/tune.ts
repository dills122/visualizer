import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, RepeatWrapping } from 'three/webgpu';
import { turnHue } from '../render/colour';
import { float, texture, uniform, vec2 } from '../render/tsl';
import type { MusicState } from '../music/tracker';
import type { Node } from '../render/tsl';
import type { MusicUniforms } from '../render/uniforms';
import { Notes, heightOf } from './singer';

const ROWS = 256;
const ROWS_PER_SECOND = 60;
/** Seconds between two leaps of the line. In a quick run it keeps its place in between, where it would flicker. */
const APART = 0.4;
/** How far is a leap, where the whole range is 2. */
const LEAP = 0.1;
/** Seconds in which `pitch` follows what is sung. */
const PITCH_GLIDE = 0.05;

/** The colour of all that sings: across from the rest of the picture, whatever its palette. */
export const singerColour = (u: MusicUniforms): Node => turnHue(u.palette(0.72), 2.6);

/** What is sung as one line that moves up and down, now and in the last four seconds, for a scene to draw. */
export class Tune {
  private readonly notes = new Notes();
  private readonly rows = new Uint16Array(ROWS * 4);
  private readonly past: DataTexture;
  private readonly head = uniform(0);
  private written = 0;
  private pending = 0;
  private heard = 0;
  private since = APART;
  private goal = 0;
  private line = 0;
  private lead = 0;
  private pitch = 0;
  private going = 0;
  /** Like `struck`, but dying away row by row, and the wave that it sets off. */
  private syllable = 0;
  private wave = 0;
  /** Seconds since the last syllable. */
  private quiet = 9;
  /** How strongly somebody sings, 0..1. Dies away slowly. */
  strength = 0;
  /** How high the tune is, -1..1, and 0 when nobody sings. */
  height = 0;
  /**
   * How sure it is that this is a tune, 0..1: strong enough, and with a new note or syllable now and then.
   * A chord that is only held, or drums, bring it back to 0. For scenes that change as a whole when somebody sings.
   */
  sure = 0;
  /** 1 when a note or syllable begins, then dying away. */
  struck = 0;
  /** The same for shaders. */
  readonly justNow = uniform(0);

  constructor() {
    this.past = new DataTexture(this.rows, 1, ROWS, RGBAFormat, HalfFloatType);
    this.past.magFilter = this.past.minFilter = LinearFilter;
    this.past.wrapT = RepeatWrapping;
    this.past.needsUpdate = true;
  }

  /** Where the line itself is, -1..1. Unlike `height`, it stays there while nobody sings. */
  get place(): number {
    return this.line;
  }

  hear(m: MusicState): void {
    const follow = (now: number, to: number, seconds: number, dt = m.dt) => now + (to - now) * (1 - Math.exp(-dt / seconds));
    // Whatever was sung while another scene played is not known here.
    if (Math.abs(m.time - this.heard) > 1) this.rows.fill(0);
    this.heard = m.time;
    this.since += m.dt;
    // `pitch` glides to each note; this looks ahead to where it is going.
    const going = m.pitch + (m.pitch - this.pitch) / Math.expm1(Math.max(m.dt, 1e-3) / PITCH_GLIDE);
    const steady = Math.abs(going - this.going) < 0.04;
    // While a syllable dies away its pitch is anybody's guess, so the line waits for the next.
    const dying = m.lead < 0.15 || m.lead < this.lead - 0.9 * m.dt;
    [this.pitch, this.going, this.lead] = [m.pitch, going, m.lead];
    if (steady && !dying) {
      const wanted = heightOf(going);
      if (Math.abs(wanted - this.goal) < LEAP) this.goal = follow(this.goal, wanted, 0.12);
      else if (this.since >= APART) {
        [this.goal, this.since] = [wanted, 0];
        // The pen has to be up before the line moves.
        for (const back of [0, 1]) this.rows[((this.written - back + ROWS) % ROWS) * 4 + 2] = 0;
      }
    }
    this.quiet += m.dt;
    const begins = this.notes.begins(m);
    if (begins) [this.syllable, this.quiet] = [1, 0];
    // Moved on row by row, or a leap would have stairs in it when frames are slow.
    for (this.pending += m.dt * ROWS_PER_SECOND; this.pending >= 1; this.pending -= 1) {
      this.line = follow(this.line, this.goal, 0.04, 1 / ROWS_PER_SECOND);
      // It outlasts the breath between two syllables.
      this.strength = follow(this.strength, m.lead, m.lead > this.strength ? 0.03 : 0.4, 1 / ROWS_PER_SECOND);
      this.syllable *= Math.exp(-1 / ROWS_PER_SECOND / 0.2);
      this.wave = follow(this.wave, Math.min(1, this.syllable * this.strength * 2), 0.035, 1 / ROWS_PER_SECOND);
      const row = (++this.written % ROWS) * 4;
      this.rows[row] = DataUtils.toHalfFloat(this.strength);
      this.rows[row + 1] = DataUtils.toHalfFloat(this.line);
      this.rows[row + 2] = DataUtils.toHalfFloat(Math.min(1, Math.max(0, 1.3 - 4 * Math.abs(this.goal - this.line))));
      this.rows[row + 3] = DataUtils.toHalfFloat(this.wave);
      this.past.needsUpdate = true;
    }
    this.head.value = (this.written % ROWS) + this.pending;
    this.height = follow(this.height, this.line * Math.min(1, this.strength * 1.6), 0.07);
    this.struck = begins ? 1 : this.struck * Math.exp(-m.dt / 0.2);
    this.justNow.value = this.struck;
    const enough = Math.min(1, Math.max(0, (this.strength - 0.25) / 0.25));
    this.sure = follow(this.sure, enough * Math.min(1, Math.max(0, (2.4 - this.quiet) / 1.2)), 0.12);
  }

  /**
   * The line `age` seconds ago: how strong, 0..1, how high, -1..1, 0 in place of 1 where it leaps, for scenes
   * that lift the pen there, and a wave from 0 to about 0.7 and back for every syllable. Works in every kind of shader.
   */
  at = (age: Node): Node => {
    const row = this.head.sub(float(age).mul(ROWS_PER_SECOND).clamp(0, ROWS - 4).add(1)).add(0.5).div(ROWS);
    return (texture(this.past, vec2(0.5, row)) as Node).level(0);
  };

  dispose(): void {
    this.past.dispose();
  }
}
