import { Color, DataTexture, DataUtils, HalfFloatType, LinearFilter, RGFormat, RepeatWrapping, ClampToEdgeWrapping, Vector2 } from 'three/webgpu';
import { Fn, float, mix, smoothstep, texture, uniform, vec2, vec3 } from './tsl';
import type { Node } from './tsl';
import type { MusicState } from '../music/tracker';
import type { Rgb } from './palette';
import { PALETTES } from './palette';

const BINS = 64;
const ROWS = 256;
const ROWS_PER_SECOND = 60;
const SOFT_ROWS = 15;

/** The current music, and its last four seconds, as shader inputs shared by every scene. */
export class MusicUniforms {
  readonly dt = uniform(1 / 60);
  /** Steady seconds, for motion that should not follow the music. */
  readonly clock = uniform(0);
  readonly flow = uniform(0);
  readonly level = uniform(0);
  readonly bass = uniform(0);
  readonly mid = uniform(0);
  readonly high = uniform(0);
  readonly kick = uniform(0);
  readonly hat = uniform(0);
  readonly beat = uniform(0);
  readonly beatCount = uniform(0);
  readonly intensity = uniform(0);
  readonly drop = uniform(0);
  readonly flash = uniform(0);
  /** 1 normally, lower when the listener prefers reduced motion. */
  readonly motion = uniform(1);
  readonly resolution = uniform(new Vector2(1, 1));
  readonly aspect = uniform(1);

  private readonly stops = PALETTES[0].stops.map((c) => uniform(new Color(...c)));
  /** For each moment and pitch: how loud it was, and the average over the quarter second before. */
  private readonly rows = new Uint16Array(BINS * ROWS * 2);
  private readonly recent = Array.from({ length: SOFT_ROWS }, () => new Float32Array(BINS));
  private readonly historyTexture: DataTexture;
  private readonly head = uniform(0);
  private written = 0;
  private pending = 0;

  constructor() {
    const t = new DataTexture(this.rows, BINS, ROWS, RGFormat, HalfFloatType);
    t.magFilter = t.minFilter = LinearFilter;
    t.wrapS = ClampToEdgeWrapping;
    t.wrapT = RepeatWrapping;
    t.needsUpdate = true;
    this.historyTexture = t;
  }

  update(m: MusicState): void {
    this.dt.value = m.dt;
    this.clock.value += m.dt;
    for (const key of ['flow', 'level', 'bass', 'mid', 'high', 'kick', 'hat', 'beatCount', 'intensity', 'drop', 'flash'] as const) {
      this[key].value = m[key];
    }
    this.beat.value = m.beatPulse;

    this.pending += m.dt * ROWS_PER_SECOND;
    while (this.pending >= 1) {
      this.pending -= 1;
      this.written++;
      this.recent[this.written % SOFT_ROWS].set(m.spectrum);
      const row = (this.written % ROWS) * BINS * 2;
      for (let i = 0; i < BINS; i++) {
        let sum = 0;
        for (const past of this.recent) sum += past[i];
        this.rows[row + i * 2] = DataUtils.toHalfFloat(m.spectrum[i]);
        this.rows[row + i * 2 + 1] = DataUtils.toHalfFloat(sum / SOFT_ROWS);
      }
      this.historyTexture.needsUpdate = true;
    }
    this.head.value = (this.written % ROWS) + this.pending;
  }

  setPalette(stops: Rgb[]): void {
    stops.forEach((c, i) => this.stops[i].value.setRGB(...c));
  }

  /** How loud `pitch` (0 low, 1 high) was `age` seconds ago, 0..1. Works in vertex and fragment shaders. */
  heard = (pitch: Node, age: Node): Node => this.past(pitch, age).r;

  /**
   * The same, averaged over a quarter of a second: beats slower than three a second still swell and fade,
   * anything quicker holds steady. Use it for light that covers much of the screen, which must not flicker.
   */
  heardSoftly = (pitch: Node, age: Node): Node => this.past(pitch, age).g;

  private past(pitch: Node, age: Node): Node {
    const rowsBack = float(age).mul(ROWS_PER_SECOND).clamp(0, ROWS - 4).add(1);
    const v = this.head.sub(rowsBack).add(0.5).div(ROWS);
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
}
