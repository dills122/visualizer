import { DataUtils } from 'three/webgpu';

/** Half the size of the lamp each way. Seen from above it is an oval. */
export const TANK = { wide: 2.15, high: 1, deep: 0.62 };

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
const STEP = 1 / 60;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/**
 * The wax of a lava lamp, as a few hundred soft pieces that push each other away when crowded and pull together when
 * not, which is what gives it a skin that stretches, necks and pinches off. The floor warms it, the top cools it, and
 * it floats or sinks by how warm it is. The pressures are Clavet, Beaudoin and Poulin's double density relaxation.
 */
export class Wax {
  readonly count: number;
  /** x, y, z for each piece. */
  readonly at: Float32Array;
  readonly speed: Float32Array;
  readonly warm: Float32Array;
  /** Pieces further apart than this do not feel each other. */
  readonly reach: number;
  private readonly was: Float32Array;
  private readonly push: Float32Array;
  private readonly flow: Float32Array;
  private readonly gain: Float32Array;
  private readonly order: Uint16Array;
  private readonly close: Float32Array;
  private readonly crowd: Float32Array;
  private readonly pairs = new Int32Array(1 << 16);
  private readonly gaps = new Float32Array(1 << 15);
  private owed = 0;
  time = 0;

  constructor(count: number) {
    this.count = count;
    this.at = new Float32Array(count * 3);
    this.was = new Float32Array(count * 3);
    this.speed = new Float32Array(count * 3);
    this.push = new Float32Array(count * 3);
    this.flow = new Float32Array(count * 3);
    this.warm = new Float32Array(count);
    this.close = new Float32Array(count);
    this.crowd = new Float32Array(count);
    this.order = Uint16Array.from({ length: count }, (_, i) => i);
    this.gain = new Float32Array(count);
    this.reach = CROWDED * Math.cbrt(WAX_VOLUME / count);
    this.settle();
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
    const { at, was, speed, warm, count: n } = this;
    this.time = (this.time + STEP) % 3600;
    this.gain.fill(0);
    this.flow.fill(0);
    const found = this.findPairs();
    // Which way is out, for each piece: away from its neighbours. Zero deep inside, long where the skin bulges.
    const out = this.push.fill(0);
    for (let p = 0; p < found; p++) {
      const i = this.pairs[p * 2];
      const j = this.pairs[p * 2 + 1];
      const q = 1 / this.reach - 1 / Math.max(this.gaps[p], 1e-3);
      for (let k = 0; k < 3; k++) {
        const d = (at[j * 3 + k] - at[i * 3 + k]) * q;
        out[i * 3 + k] += d;
        out[j * 3 + k] -= d;
      }
    }
    for (let p = 0; p < found; p++) {
      const i = this.pairs[p * 2];
      const j = this.pairs[p * 2 + 1];
      const q = 1 - this.gaps[p] / this.reach;
      // Neighbours share their warmth and drag one another along.
      const dw = (warm[j] - warm[i]) * q * SHARE * STEP;
      const alike = Math.max(0, 1 - Math.abs(warm[j] - warm[i]) / APART);
      const drawn = 0.09 * Math.max(0.15, alike);
      // The skin pulls itself flat: bumps sink, arms draw in or pinch off, and what is left is round.
      const tight = SKIN_PULL * alike * STEP;
      this.gain[i] += dw;
      this.gain[j] -= dw;
      for (let k = 0; k < 3; k++) {
        const dv = (speed[j * 3 + k] - speed[i * 3 + k]) * q * drawn - (out[i * 3 + k] - out[j * 3 + k]) * tight;
        this.flow[i * 3 + k] += dv;
        this.flow[j * 3 + k] -= dv;
      }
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
      for (let k = i * 3; k < i * 3 + 3; k++) {
        const most = 2.2;
        speed[k] = Math.min(most, Math.max(-most, speed[k]));
        was[k] = at[k];
        at[k] += speed[k] * STEP;
      }
    }
    this.relax();
    for (let i = 0; i < n; i++) this.keepIn(i);
    for (let k = 0; k < n * 3; k++) speed[k] = (at[k] - was[k]) / STEP;
  }

  /** Crowded pieces spread, sparse ones draw together. */
  private relax(): void {
    const { at, push, count: n, reach } = this;
    const found = this.findPairs();
    const crowd = this.crowd.fill(0);
    const close = this.close.fill(0);
    for (let p = 0; p < found; p++) {
      const i = this.pairs[p * 2];
      const j = this.pairs[p * 2 + 1];
      const q = 1 - this.gaps[p] / reach;
      crowd[i] += q * q;
      crowd[j] += q * q;
      close[i] += q * q * q;
      close[j] += q * q * q;
    }
    push.fill(0);
    for (let p = 0; p < found; p++) {
      const i = this.pairs[p * 2];
      const j = this.pairs[p * 2 + 1];
      const q = 1 - this.gaps[p] / reach;
      // Warm wax and cold wax have a skin of liquid between them: they slide past each other and do not stick.
      const alike = Math.max(0, 1 - Math.abs(this.warm[i] - this.warm[j]) / APART);
      const strain = (crowd[i] + crowd[j] - 2 * EASE) * STIFF * q;
      const force = (strain < 0 ? strain * alike : strain) + (close[i] + close[j]) * NEAR * q * q;
      const shove = Math.min(0.02, Math.max(-0.02, force * reach)) / Math.max(this.gaps[p], 1e-4) / 2;
      for (let k = 0; k < 3; k++) {
        const d = (at[j * 3 + k] - at[i * 3 + k]) * shove;
        push[i * 3 + k] -= d;
        push[j * 3 + k] += d;
      }
    }
    const most = reach * 0.12;
    for (let k = 0; k < n * 3; k++) at[k] += Math.min(most, Math.max(-most, push[k]));
  }

  /** Kept in order from left to right, so that only close pieces are ever compared. */
  private findPairs(): number {
    const { at, order, count: n, reach } = this;
    for (let i = 1; i < n; i++) { // nearly in order already, which this way of sorting is quick at
      const one = order[i];
      const x = at[one * 3];
      let k = i - 1;
      for (; k >= 0 && at[order[k] * 3] > x; k--) order[k + 1] = order[k];
      order[k + 1] = one;
    }
    const near = reach * reach;
    let found = 0;
    for (let a = 0; a < n; a++) {
      const i = order[a];
      const [x, y, z] = [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]];
      for (let b = a + 1; b < n; b++) {
        const j = order[b];
        const dx = at[j * 3] - x;
        if (dx > reach) break;
        const dy = at[j * 3 + 1] - y;
        const dz = at[j * 3 + 2] - z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= near) continue;
        if (found >= this.gaps.length) return found;
        this.pairs[found * 2] = i;
        this.pairs[found * 2 + 1] = j;
        this.gaps[found++] = Math.sqrt(d2);
      }
    }
    return found;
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
/** How far a piece feels, in widths of a piece. */
const CROWDED = 2.05;
/** How crowded a piece likes to be, and how strongly it objects. */
const EASE = 3.2;
const STIFF = 0.008;
const NEAR = 0.01;
const LIFT = 3;
const SKIN_PULL = 0.06;
const COOL = 0.7;
const SHARE = 0.12;
const APART = 0.13;

/** Twelve bits of 0..1 as half floats, which is quicker than working each one out. */
const HALF = Uint16Array.from({ length: 4097 }, (_, i) => DataUtils.toHalfFloat(i / 4096));
const half = (v: number): number => HALF[v <= 0 ? 0 : v >= 1 ? 4096 : (v * 4096) | 0];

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
  /** The layer in which the pool ends, for each upright line through the block. Its own glow is where the light starts. */
  private readonly shore: Uint8Array;
  private beam: Float32Array;
  private spread: Float32Array;

  constructor(cell: number) {
    this.across = Math.round((Block.half.x * 2) / cell);
    this.up = Math.round((Block.half.y * 2) / cell);
    this.deep = Math.round((Block.half.z * 2) / cell);
    const cells = this.across * this.up * this.deep;
    this.data = new Uint16Array(cells * 4).fill(half(1));
    this.wax = new Float32Array(cells);
    this.heat = new Float32Array(cells);
    this.shore = new Uint8Array(this.across * this.deep);
    this.beam = new Float32Array(this.across * this.deep);
    this.spread = new Float32Array(this.across * this.deep);
  }

  /** `pool` is how deep the molten wax on the floor is at `x`, `z`. */
  fill(from: Wax, pool: (x: number, z: number) => number): void {
    this.melt(from);
    this.flood(pool);
    this.shine();
  }

  private melt({ at, warm, count, reach }: Wax): void {
    const { across, up, deep, wax, heat } = this;
    wax.fill(0);
    heat.fill(0);
    const size = reach * 1.2;
    const [rx, ry, rz] = [(size * across) / Block.half.x / 2, (size * up) / Block.half.y / 2, (size * deep) / Block.half.z / 2];
    // What the middle of a large blob adds up to, so that it comes to one.
    const full = (reach / CROWDED / size) ** 3 / (4 * Math.PI * 0.0508);
    for (let i = 0; i < count; i++) {
      const x = ((at[i * 3] / Block.half.x + 1) * across) / 2 - 0.5;
      const y = ((at[i * 3 + 1] / Block.half.y + 1) * up) / 2 - 0.5;
      const z = ((at[i * 3 + 2] / Block.half.z + 1) * deep) / 2 - 0.5;
      const w = Math.min(1, Math.max(0, warm[i]));
      for (let c = Math.max(0, Math.ceil(z - rz)); c <= Math.min(deep - 1, z + rz); c++) {
        const dz = ((c - z) / rz) ** 2;
        for (let b = Math.max(0, Math.ceil(y - ry)); b <= Math.min(up - 1, y + ry); b++) {
          const dyz = dz + ((b - y) / ry) ** 2;
          if (dyz >= 1) continue;
          const row = (c * up + b) * across;
          const span = Math.sqrt(1 - dyz) * rx;
          for (let a = Math.max(0, Math.ceil(x - span)); a <= Math.min(across - 1, x + span); a++) {
            const k = 1 - dyz - ((a - x) / rx) ** 2;
            const much = k * k * k * full;
            wax[row + a] += much;
            heat[row + a] += much * w;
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
          const much = Math.min(1, SKIN * 2 + (top - ((b + 0.5) / up * 2 - 1) * y) / soft);
          if (much <= 0) break;
          if (much > SKIN) this.shore[c * across + a] = b + 1;
          const cell = (c * up + b) * across + a;
          wax[cell] += much;
          heat[cell] += much * 0.6;
        }
      }
    }
  }

  /** Carries the light up through the lamp a layer at a time, a little wider in each. */
  private shine(): void {
    const { across, up, deep, wax, heat, data } = this;
    const blocked = (7 * Block.half.y * 2) / up;
    this.beam.fill(1);
    for (let b = 0; b < up; b++) {
      const { beam, spread } = this;
      for (let c = 0; c < deep; c++) {
        for (let a = 0; a < across; a++) {
          const here = c * across + a;
          const cell = (c * up + b) * across + a;
          const near = beam[c * across + Math.max(0, a - 1)] + beam[c * across + Math.min(across - 1, a + 1)]
            + beam[Math.max(0, c - 1) * across + a] + beam[Math.min(deep - 1, c + 1) * across + a];
          const light = b <= this.shore[here] ? 1 : beam[here] * 0.6 + near * 0.1;
          const much = wax[cell];
          spread[here] = light * (1 - Math.min(0.9, b <= this.shore[here] ? 0 : Math.max(0, much - 0.15) * blocked)) + (1 - light) * 0.012;
          const o = cell * 4;
          data[o] = half(much * 0.5);
          data[o + 1] = half(much > 1e-4 ? heat[cell] / much : 0.5);
          data[o + 2] = half(light);
        }
      }
      [this.beam, this.spread] = [spread, beam];
    }
  }
}
