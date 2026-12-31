import { SPECTRUM_BINS } from '../audio/types';
import { CROWDED, HALF, Pieces, half, melt } from './pieces';

/** Half the size of the lamp each way. Seen from above it is an oval. */
export const TANK = { wide: 2.15, high: 1, deep: 0.62 };

/** Low pitches warm the centre of the floor, high ones its ends. */
export class FloorHeat {
  private readonly across = new Float32Array(SPECTRUM_BINS / 4);

  step(spectrum: Float32Array, dt: number): void {
    const ease = 1 - Math.exp(-dt / 0.5);
    for (let i = 0; i < this.across.length; i++) {
      const j = i * 4;
      const loud = (spectrum[j] + spectrum[j + 1] + spectrum[j + 2] + spectrum[j + 3]) / 4;
      this.across[i] += (loud - this.across[i]) * ease;
    }
  }

  /** Normalised position, -1..1. The last band covers the edge where the wax curves back in. */
  at(x: number): number {
    const at = Math.abs(x) * this.across.length;
    const i = Math.min(this.across.length - 2, Math.floor(at));
    return this.across[i] + (this.across[i + 1] - this.across[i]) * Math.min(1, at - i);
  }
}

/** What the music does to the lamp. */
export interface Warmth {
  /** How hot the floor is at `x`, -1..1 across the lamp. */
  heat: (x: number) => number;
  /** A knock from below, 1 at the hit. */
  kick: number;
  /** 0..1, how hard the pool boils. */
  boil: number;
  /** How fast time runs. */
  pace: number;
}

/** Where the floor is hot, 1, and where it is cool, -1. The places slowly change about. */
export const hotness = (x: number, time: number): number => Math.sin(x * 4.4 + time * 0.06) * Math.cos(x * 1.7 - time * 0.043 + 0.5);

/** Wax this warm neither floats nor sinks. */
const EVEN = 0.5;
const { STEP } = Pieces;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/**
 * The wax of a lava lamp: soft pieces (see pieces.ts) that the floor warms and the top cools, and that float or sink by
 * how warm they are.
 */
export class Wax extends Pieces {
  readonly warm: Float32Array;
  time = 0;
  private readonly gain: Float32Array;
  private owed = 0;

  constructor(count: number) {
    super(count, WAX_VOLUME);
    this.warm = new Float32Array(count);
    this.gain = new Float32Array(count);
    this.settle();
  }

  /** Warm wax and cold wax have a skin of liquid between them: they slide past each other and do not stick. */
  protected override alike(i: number, j: number): number {
    return Math.max(0, 1 - Math.abs(this.warm[i] - this.warm[j]) / APART);
  }

  /** As if the lamp had been on for a while: a pool below, blobs on their way up and down, some wax at the top. */
  settle(): void {
    const n = this.count;
    const gap = this.reach / CROWDED;
    let i = 0;
    const blob = (x: number, y: number, z: number, share: number, warm: number, flat = 1) => {
      const many = Math.min(n - i, Math.round(n * share));
      const r = gap * Math.cbrt((many * 3) / (4 * Math.PI));
      for (let k = 0; k < many; k++, i++) {
        const out = r * Math.cbrt((k + 0.5) / many);
        const up = 1 - (2 * ((k * 0.618034) % 1));
        const side = Math.sqrt(1 - up * up);
        const wide = 1 / Math.sqrt(flat);
        this.at.set([x + Math.cos(k * GOLDEN) * side * out * wide, y + up * out * flat, z + Math.sin(k * GOLDEN) * side * out * wide], i * 3);
        this.warm[i] = warm;
      }
    };
    blob(-0.95, 0.12, 0.05, 0.13, 0.72, 1.25);
    blob(0.5, -0.12, -0.1, 0.1, 0.75, 1.3);
    blob(1.2, 0.42, 0.05, 0.08, 0.6);
    blob(-0.25, 0.62, 0.1, 0.09, 0.42, 0.8);
    blob(-0.32, -0.25, 0.12, 0.03, 0.4);
    blob(-1.35, -0.8, 0, 0.12, 0.6, 0.5);
    blob(1.05, -0.75, 0, 0.14, 0.7, 0.5);
    blob(0.35, -0.85, 0, 0.12, 0.55, 0.4);
    blob(-0.5, -0.82, 0, 1, 0.65, 0.4);
    this.speed.fill(0);
    this.owed = 0;
    this.time = 0;
    for (let k = 0; k < n; k++) this.keepIn(k);
  }

  /** Moves on by `dt` seconds of the listener's time. */
  step(dt: number, warmth: Warmth): void {
    this.owed = Math.min(this.owed + dt * warmth.pace, STEP * 5);
    while (this.owed >= STEP) {
      this.owed -= STEP;
      this.advance(warmth);
    }
  }

  private advance({ heat, kick, boil }: Warmth): void {
    const { at, speed, warm, gain, count: n } = this;
    this.time = (this.time + STEP) % (Math.PI * 2000);
    // Neighbours share their warmth.
    const found = this.mingle(0.09, SKIN_PULL);
    gain.fill(0);
    for (let p = 0; p < found; p++) {
      const [i, j] = [this.pairs[p * 2], this.pairs[p * 2 + 1]];
      const dw = (warm[j] - warm[i]) * (1 - this.gaps[p] / this.reach) * SHARE * STEP;
      gain[i] += dw;
      gain[j] -= dw;
    }
    // What rises must be replaced by something sinking: mostly it matters who is warmer than the rest.
    let mean = 0;
    for (let i = 0; i < n; i++) mean += warm[i] / n;
    const even = EVEN + (mean - EVEN) * 0.8;
    for (let i = 0; i < n; i++) {
      const [x, y, z] = [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]];
      const floor = Math.exp((-1 - y) / 0.2);
      const roof = Math.exp((y - 1) / 0.35);
      // The floor has hot places and cool ones, which slowly change about. The roof has them the other way round.
      const place = hotness(x, this.time);
      const lit = (heat(x / TANK.wide) + boil * 0.9) * (1 + 0.95 * place);
      let w = warm[i] + this.gain[i];
      w += STEP * (floor * lit * 1.1 * (1.35 - w) - roof * COOL * (1 - 0.6 * place) * (w + 0.1) - 0.03 * (w - 0.4));
      warm[i] = Math.min(1.4, Math.max(-0.3, w));
      const lift = (warm[i] - even) * LIFT + boil * place * 3.2;
      // The liquid turns slowly too: rising along the middle line, so that blobs wander and roll.
      const t = this.time * 0.21;
      const sway = Math.sin(y * 2.1 + t * 1.7 + x) * 0.05 + Math.cos(x * 2.3 - t * 2.3) * 0.04;
      const cling = floor * 0.5 * Math.max(0, 1.05 - warm[i]);
      const knock = kick * floor * (0.5 + 0.5 * Math.sin(x * 4.2 + t * 9)) * 3.4;
      // A lone drop has more skin for its size, and the liquid holds it back.
      const drag = Math.exp(-(1.5 + 5 / (1 + this.crowd[i])) * STEP);
      speed[i * 3] = speed[i * 3] * drag + this.flow[i * 3] + sway * STEP * 2;
      speed[i * 3 + 1] = speed[i * 3 + 1] * drag + this.flow[i * 3 + 1] + (lift + knock - cling) * STEP;
      speed[i * 3 + 2] = speed[i * 3 + 2] * drag + this.flow[i * 3 + 2] + (Math.sin(x * 1.9 + t) * 0.08 - z * 0.25) * STEP;
    }
    this.move(2.2, (i) => this.keepIn(i));
  }

  private keepIn(i: number): void {
    const { at } = this;
    const edge = 0.09;
    at[i * 3 + 1] = Math.min(TANK.high - edge, Math.max(-TANK.high + 0.02, at[i * 3 + 1]));
    const out = Math.hypot(at[i * 3] / (TANK.wide - edge), at[i * 3 + 2] / (TANK.deep - edge));
    if (out > 1) {
      at[i * 3] /= out;
      at[i * 3 + 2] /= out;
    }
  }
}

/** About a tenth of the lamp. */
const WAX_VOLUME = 1.15;
const LIFT = 3;
const SKIN_PULL = 0.06;
const COOL = 0.7;
const SHARE = 0.12;
const APART = 0.13;

/** A ball of wax: where, and how large. */
export interface Ball { x: number; y: number; z: number; r: number }

/** Where in the block's first number the surface of the wax lies. */
export const SKIN = 0.19;

/**
 * The lamp as a block of small cubes, for a shader to look through. For each: how much wax (its surface is at `SKIN`),
 * how warm it is, and how much of the light from below gets there past the wax underneath.
 */
export class Block {
  /** Half the size of the block. It reaches a little past the glass. */
  static readonly half = { x: TANK.wide + 0.07, y: TANK.high + 0.04, z: TANK.deep + 0.02 };
  readonly across: number;
  readonly up: number;
  readonly deep: number;
  readonly data: Uint16Array;
  private readonly wax: Float32Array;
  private readonly heat: Float32Array;
  private readonly song: Float32Array;
  /** The layer in which the pool ends, for each upright line through the block. Its own glow is where the light starts. */
  private readonly shore: Uint8Array;
  private readonly beam: Float32Array;
  private readonly spread: Float32Array;
  private readonly heights: Float64Array;

  constructor(cell: number) {
    this.across = Math.round((Block.half.x * 2) / cell);
    this.up = Math.round((Block.half.y * 2) / cell);
    this.deep = Math.round((Block.half.z * 2) / cell);
    this.heights = Float64Array.from({ length: this.up }, (_, b) => ((b + 0.5) / this.up * 2 - 1) * Block.half.y);
    const cells = this.across * this.up * this.deep;
    this.data = new Uint16Array(cells * 4).fill(half(1));
    this.wax = new Float32Array(cells);
    this.heat = new Float32Array(cells);
    this.song = new Float32Array(cells);
    this.shore = new Uint8Array(this.across * this.deep);
    this.beam = new Float32Array(this.across * this.deep);
    this.spread = new Float32Array(this.across * this.deep);
  }

  /** `pool` is how deep the molten wax on the floor is at `x`, `z`; `song` is the wax that belongs to the singer. */
  fill(from: Wax, pool: (x: number, z: number) => number, song: readonly Ball[] = []): void {
    this.pour(from);
    this.sing(song);
    this.flood(pool);
    this.shine();
  }

  private pour(from: Wax): void {
    this.wax.fill(0);
    this.heat.fill(0);
    melt(from, { across: this.across, up: this.up, deep: this.deep, half: Block.half }, this.wax, from.warm, this.heat);
  }

  /** Adds the singer's wax, which keeps a mark of its own, so that it can be told from the rest wherever they melt together. */
  private sing(balls: readonly Ball[]): void {
    const { wax, heat, song, across, up, deep } = this;
    song.fill(0);
    const { x: hx, y: hy, z: hz } = Block.half;
    for (const { x, y, z, r } of balls) {
      if (r < 0.02) continue;
      const far = r * 1.7; // it fades out softly, so that it draws a neck when it meets other wax
      const cells = (at: number, size: number, many: number) => [
        Math.max(0, Math.floor(((at - far) / size + 1) * many / 2)), Math.min(many - 1, Math.ceil(((at + far) / size + 1) * many / 2)),
      ];
      const [a0, a1] = cells(x, hx, across);
      const [b0, b1] = cells(y, hy, up);
      const [c0, c1] = cells(z, hz, deep);
      for (let c = c0; c <= c1; c++) {
        for (let b = b0; b <= b1; b++) {
          for (let a = a0; a <= a1; a++) {
            const dx = ((a + 0.5) / across * 2 - 1) * hx - x;
            const dy = ((b + 0.5) / up * 2 - 1) * hy - y;
            const dz = ((c + 0.5) / deep * 2 - 1) * hz - z;
            const k = 1 - (dx * dx + dy * dy + dz * dz) / (far * far);
            if (k <= 0) continue;
            const much = k * k * 0.88; // its surface comes to lie at `r`
            const cell = (c * up + b) * across + a;
            wax[cell] += much;
            heat[cell] += much;
            song[cell] += much;
          }
        }
      }
    }
  }

  /** Wax that never leaves the floor. Blobs rise out of it and sink back in. */
  private flood(pool: (x: number, z: number) => number): void {
    const { across, up, deep, wax, heat } = this;
    const { x, y, z } = Block.half;
    const soft = 0.22;
    for (let c = 0; c < deep; c++) {
      for (let a = 0; a < across; a++) {
        this.shore[c * across + a] = 0;
        const top = pool(((a + 0.5) / across * 2 - 1) * x, ((c + 0.5) / deep * 2 - 1) * z) - y;
        for (let b = 0; b < up; b++) {
          const much = Math.min(1, SKIN * 2 + (top - this.heights[b]) / soft);
          if (much <= 0) break;
          if (much > SKIN) this.shore[c * across + a] = b + 1;
          const cell = (c * up + b) * across + a;
          wax[cell] += much;
          heat[cell] += much * 0.6;
        }
      }
    }
  }

  /** Carries the light up through the lamp a layer at a time, a little wider in each. Plainly written, for speed. */
  private shine(): void {
    const { across, up, deep, wax, heat, song, shore, data } = this;
    const table = HALF;
    const blocked = (7 * Block.half.y * 2) / up;
    let { beam, spread } = this;
    beam.fill(1);
    for (let b = 0; b < up; b++) {
      for (let c = 0; c < deep; c++) {
        const line = c * across;
        const before = c > 0 ? line - across : line;
        const after = c < deep - 1 ? line + across : line;
        const row = (c * up + b) * across;
        for (let a = 0; a < across; a++) {
          const here = (line + a) | 0;
          const cell = (row + a) | 0;
          const much = wax[cell];
          let light = 1;
          let past = 1;
          if (b > shore[here]) {
            const near = beam[a > 0 ? here - 1 : here] + beam[a < across - 1 ? here + 1 : here] + beam[before + a] + beam[after + a];
            light = beam[here] * 0.6 + near * 0.1;
            const stopped = Math.max(0, (much - 0.15) * blocked);
            past = light * (1 - Math.min(0.9, stopped)) + (1 - light) * 0.012;
          }
          spread[here] = past;
          const o = cell << 2;
          // Clamp before looking up the half floats. The weighted average light is already in [0, 1].
          const thick = much * 2048;
          data[o] = table[Math.min(4096, thick) | 0];
          const warm = much > 1e-4 ? (heat[cell] / much) * 4096 : 2048;
          data[o + 1] = table[Math.max(0, Math.min(4096, warm)) | 0];
          data[o + 2] = table[(light * 4096) | 0];
          const own = song[cell];
          data[o + 3] = own === 0 ? 0 : table[own >= much ? 4096 : ((own / much) * 4096) | 0];
        }
      }
      const swap = beam;
      beam = spread;
      spread = swap;
    }
  }
}
