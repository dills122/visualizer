import { Color, DataTexture, DataUtils, HalfFloatType, LinearFilter, RedFormat, RGBAFormat, RGFormat, RepeatWrapping, ClampToEdgeWrapping, Vector2 } from 'three/webgpu';
import { Clock } from './clock';
import { Fn, float, fract, mix, smoothstep, texture, uniform, vec2, vec3 } from './tsl';
import type { Node } from './tsl';
import { WAVE_POINTS } from '../audio/types';
import type { MusicState } from '../music/tracker';
import type { Rgb } from './palette';
import { DYES, PALETTES, dyes, singerOf } from './palette';

const BINS = 64;
const BASS_BINS = 16; // The first 16 log bands span 30–144 Hz.
const TUNE_STRIDE = 8; // Two RGBA texels per moment.
const ROWS = 256;
const ROWS_PER_SECOND = 60;
const SOFT_ROWS = 15;
/** The tune is smoothed over this many moments to either side, or fewer just after it was heard. */
const GLIDE = 9;

/** The current music, and its last four seconds, as shader inputs shared by every scene. */
export class MusicUniforms {
  readonly dt = uniform(1 / 60);
  /** Steady seconds, for motion that should not follow the music. */
  readonly clock = new Clock();
  /** `flow` in the music, which runs faster when the music is bigger. */
  readonly flow = new Clock();
  readonly level = uniform(0);
  readonly bass = uniform(0);
  readonly mid = uniform(0);
  readonly high = uniform(0);
  readonly kick = uniform(0);
  readonly hat = uniform(0);
  readonly snare = uniform(0);
  /** What sings: how strongly, a pulse for each note or syllable, and how high it is. */
  readonly lead = uniform(0);
  readonly note = uniform(0);
  readonly pitch = uniform(0.4);
  readonly beat = uniform(0);
  readonly intensity = uniform(0);
  readonly drop = uniform(0);
  readonly flash = uniform(0);
  /** 1 normally, lower when the listener prefers reduced motion. */
  readonly motion = uniform(1);
  private wantedMotion = 1;
  readonly resolution = uniform(new Vector2(1, 1));
  readonly aspect = uniform(1);

  private readonly stops = PALETTES[0].stops.map((c) => uniform(new Color(...c)));
  private readonly dyes = dyes(PALETTES[0].stops).map((c) => uniform(new Color(...c)));
  /** A bright colour that nothing else in the palette has, for whoever sings. */
  readonly singer = uniform(new Color(...singerOf(PALETTES[0].stops)));
  private readonly wantedSinger = this.singer.value.clone();
  /** For each moment and pitch: how loud it was, and the average over the quarter second before. */
  private readonly rows = new Uint16Array(BINS * ROWS * 2);
  private readonly recent = Array.from({ length: SOFT_ROWS }, () => new Float32Array(BINS));
  private readonly historyTexture: DataTexture;
  /** First texel: the singer's strength and pitch, and both again as a smooth line. Second: bass in red. */
  private readonly tuneRows = new Uint16Array(ROWS * TUNE_STRIDE);
  private readonly tune = Array.from({ length: ROWS }, () => ({ lead: 0, pitch: 0.4 }));
  private readonly tuneTexture: DataTexture;
  private readonly wavePoints = new Uint16Array(WAVE_POINTS);
  private readonly waveTexture: DataTexture;
  private readonly head = uniform(0);
  private written = 0;
  private pending = 0;

  constructor(reducedMotion = false) {
    this.reducedMotion = reducedMotion;
    this.motion.value = this.wantedMotion;

    const t = new DataTexture(this.rows, BINS, ROWS, RGFormat, HalfFloatType);
    t.magFilter = t.minFilter = LinearFilter;
    t.wrapS = ClampToEdgeWrapping;
    t.wrapT = RepeatWrapping;
    t.needsUpdate = true;
    this.historyTexture = t;

    const s = new DataTexture(this.tuneRows, 2, ROWS, RGBAFormat, HalfFloatType);
    s.magFilter = s.minFilter = LinearFilter;
    s.wrapT = RepeatWrapping;
    s.needsUpdate = true;
    this.tuneTexture = s;

    const w = new DataTexture(this.wavePoints, WAVE_POINTS, 1, RedFormat, HalfFloatType);
    w.magFilter = w.minFilter = LinearFilter;
    w.needsUpdate = true;
    this.waveTexture = w;
  }

  /** The listener's choice takes effect immediately, even while motion is easing. */
  get reducedMotion(): boolean {
    return this.wantedMotion < 1;
  }

  set reducedMotion(wanted: boolean) {
    this.wantedMotion = wanted ? 0.45 : 1;
  }

  update(m: MusicState): void {
    this.dt.value = m.dt;
    this.motion.value += (this.wantedMotion - this.motion.value) * (1 - Math.exp(-m.dt / 0.5));
    this.singer.value.lerp(this.wantedSinger, 1 - Math.exp(-m.dt / 0.5));
    this.clock.now += m.dt;
    this.flow.now = m.flow;
    for (const key of ['level', 'bass', 'mid', 'high', 'kick', 'hat', 'snare', 'lead', 'note', 'pitch', 'intensity', 'drop', 'flash'] as const) {
      this[key].value = m[key];
    }
    this.beat.value = m.beatPulse;

    for (let i = 0; i < WAVE_POINTS; i++) this.wavePoints[i] = DataUtils.toHalfFloat(m.waveform[i]);
    this.waveTexture.needsUpdate = true;

    this.pending += m.dt * ROWS_PER_SECOND;
    while (this.pending >= 1) {
      this.pending -= 1;
      this.written++;
      this.recent[this.written % SOFT_ROWS].set(m.spectrum);
      const row = (this.written % ROWS) * BINS * 2;
      let bassPeak = 0;
      let bassSum = 0;
      for (let i = 0; i < BINS; i++) {
        let sum = 0;
        for (const past of this.recent) sum += past[i];
        const soft = sum / SOFT_ROWS;
        this.rows[row + i * 2] = DataUtils.toHalfFloat(m.spectrum[i]);
        this.rows[row + i * 2 + 1] = DataUtils.toHalfFloat(soft);
        if (i < BASS_BINS) {
          bassPeak = Math.max(bassPeak, soft);
          bassSum += soft;
        }
      }
      // A single clear pitch carries the pulse. A broad kick fills it out without stacking the bands.
      const pulse = 0.8 * bassPeak + 0.2 * (bassSum / BASS_BINS);
      this.tuneRows[(this.written % ROWS) * TUNE_STRIDE + 4] = DataUtils.toHalfFloat(pulse);
      this.historyTexture.needsUpdate = true;
      this.addTune(m.lead, m.pitch);
    }
    this.head.value = (this.written % ROWS) + this.pending;
  }

  private addTune(lead: number, pitch: number): void {
    this.tune[this.written % ROWS] = { lead, pitch };
    const moment = (ago: number) => (this.written - ago + ROWS * 2) % ROWS;
    // What was heard since then makes the last few moments smoother.
    for (let ago = 0; ago <= GLIDE * 2; ago++) {
      const reach = Math.min(GLIDE, 1 + Math.floor(ago / 2));
      let strength = 0;
      let height = 0;
      for (let near = Math.max(0, ago - reach); near <= ago + reach; near++) {
        const { lead: l, pitch: p } = this.tune[moment(near)];
        strength += l;
        height += (l + 1e-4) * p; // where it sings counts, and the gaps between syllables do not
      }
      const count = ago + reach - Math.max(0, ago - reach) + 1;
      const now = this.tune[moment(ago)];
      this.tuneRows.set([now.lead, now.pitch, strength / count, height / (strength + 1e-4 * count)].map(DataUtils.toHalfFloat), moment(ago) * TUNE_STRIDE);
    }
    this.tuneTexture.needsUpdate = true;
  }

  setPalette(stops: Rgb[]): void {
    stops.forEach((c, i) => this.stops[i].value.setRGB(...c));
    dyes(stops).forEach((c, i) => this.dyes[i].value.setRGB(...c));
    this.wantedSinger.setRGB(...singerOf(stops)); // may leap across the wheel while palettes blend, so it eases over
  }

  /** How loud `pitch` (0 low, 1 high) was `age` seconds ago, 0..1. Works in vertex and fragment shaders. */
  heard = (pitch: Node, age: Node): Node => this.past(pitch, age).r;

  /**
   * The same, averaged over a quarter of a second: beats slower than three a second still swell and fade,
   * anything quicker holds steady. Use it for light that covers much of the screen, which must not flicker.
   */
  heardSoftly = (pitch: Node, age: Node): Node => this.past(pitch, age).g;

  /**
   * The tune `age` seconds ago, up to four: how strongly it was sung in x, and how high, 0..1, in y.
   * Works in vertex and fragment shaders.
   */
  sung = (age: Node): Node => this.tuneAt(age).rg;

  /** The same as a flowing line, for drawing: it glides from note to note, and over the gaps between syllables. */
  sungSmoothly = (age: Node): Node => this.tuneAt(age).ba;

  /** Bass averaged over the same quarter second as heardSoftly, one lookup even inside a ray march. */
  bassSoftly = (age: Node): Node => (texture(this.tuneTexture, vec2(0.75, this.rowAt(age))) as Node).level(0).r;

  private tuneAt(age: Node): Node {
    return (texture(this.tuneTexture, vec2(0.25, this.rowAt(age))) as Node).level(0);
  }

  /** The sound itself as a curve, -1..1, from its start at 0 to its end at 1. Works in vertex and fragment shaders. */
  wave = (at: Node): Node => {
    const u = float(at).clamp(0, 1).mul((WAVE_POINTS - 1) / WAVE_POINTS).add(0.5 / WAVE_POINTS);
    return (texture(this.waveTexture, vec2(u, 0.5)) as Node).level(0).r;
  };

  /** The same, joined up into a loop: 0 and 1 are the same place. */
  waveLoop = (at: Node): Node => {
    const x = fract(float(at)).toVar();
    // The last fifth fades into what came just before the start.
    return mix(this.wave(x.mul(0.8).add(0.2)), this.wave(x.mul(0.8).sub(0.6)), smoothstep(0.8, 1, x));
  };

  private rowAt(age: Node): Node {
    const rowsBack = float(age).mul(ROWS_PER_SECOND).clamp(0, ROWS - 4).add(1);
    return this.head.sub(rowsBack).add(0.5).div(ROWS);
  }

  private past(pitch: Node, age: Node): Node {
    const v = this.rowAt(age);
    const u = float(pitch).clamp(0, 1).mul((BINS - 1) / BINS).add(0.5 / BINS);
    return (texture(this.historyTexture, vec2(u, v)) as Node).level(0);
  }

  /** Background at 0, highlight at 1. */
  palette = Fn(([at]: Node[]) => {
    const [a, b, c, d, e] = this.stops as Node[];
    const x = float(at).clamp(0, 1).mul(4).toVar();
    const colour = vec3(a).toVar();
    colour.assign(mix(colour, b, smoothstep(0, 1, x)));
    colour.assign(mix(colour, c, smoothstep(1, 2, x)));
    colour.assign(mix(colour, d, smoothstep(2, 3, x)));
    colour.assign(mix(colour, e, smoothstep(3, 4, x)));
    return colour;
  }) as Node;

  /** The loud colours of the palette as an endless loop: fifths are pure dyes, and between them they melt together. */
  dye = Fn(([at]: Node[]) => {
    const x = fract(float(at)).mul(DYES).toVar();
    const colour = vec3(0).toVar();
    (this.dyes as Node[]).forEach((c, i) => {
      const apart = x.sub(i).abs();
      colour.addAssign(vec3(c).mul(smoothstep(1, 0, apart.min(float(DYES).sub(apart)))));
    });
    return colour;
  }) as Node;
}
