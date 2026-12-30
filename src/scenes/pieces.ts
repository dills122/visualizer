import { DataUtils } from 'three/webgpu';

const STEP = 1 / 60;
/** How far a piece feels, in widths of a piece. */
export const CROWDED = 2.05;
/** How crowded a piece likes to be, and how strongly it objects. */
const EASE = 3.2;
const STIFF = 0.008;
const NEAR = 0.01;
/** Private to the simulation and its volume renderer. */
const distances = Symbol('distances');

/**
 * Something soft and liquid, as a few hundred pieces that push each other away when crowded and pull together when not,
 * which is what gives it a skin that stretches, necks and pinches off. The pressures are Clavet, Beaudoin and Poulin's
 * double density relaxation, and the skin that pulls itself round is after Akinci, Akinci and Teschner.
 */
export class Pieces {
  static readonly STEP = STEP;
  readonly count: number;
  /** x, y, z for each piece. */
  readonly at: Float32Array;
  readonly speed: Float32Array;
  /** Pieces further apart than this do not feel each other. */
  readonly reach: number;
  /** How crowded each piece was a moment ago. */
  protected readonly crowd: Float32Array;
  /** What neighbours add to each piece's speed, after `mingle`. */
  protected readonly flow: Float32Array;
  protected readonly pairs = new Int32Array(1 << 16);
  protected readonly gaps = new Float32Array(1 << 15);
  private readonly was: Float32Array;
  private readonly push: Float32Array;
  private readonly close: Float32Array;
  private readonly order: Uint16Array;
  readonly [distances] = { x: new Float64Array(0), y: new Float64Array(0) };

  /** `volume` is how much room all of it takes when it lies at ease. */
  constructor(count: number, volume: number) {
    this.count = count;
    this.at = new Float32Array(count * 3);
    this.was = new Float32Array(count * 3);
    this.speed = new Float32Array(count * 3);
    this.push = new Float32Array(count * 3);
    this.flow = new Float32Array(count * 3);
    this.close = new Float32Array(count);
    this.crowd = new Float32Array(count);
    this.order = Uint16Array.from({ length: count }, (_, i) => i);
    this.reach = CROWDED * Math.cbrt(volume / count);
  }

  /** How far two pieces are the same stuff: 1 sticks together, 0 slides past. */
  protected alike(_i: number, _j: number): number {
    return 1;
  }

  /**
   * Works out what neighbours do to each other's speed: drag each other along by `thick`, and pull the skin flat by
   * `tight`, so that bumps sink, arms draw in or pinch off, and what is left is round. Returns how many pairs there are.
   */
  protected mingle(thick: number, tight: number): number {
    const { at, speed, flow, reach } = this;
    const found = this.findPairs();
    // Which way is out, for each piece: away from its neighbours. Nothing deep inside, much where the skin bulges.
    const out = this.push.fill(0);
    for (let p = 0; p < found; p++) {
      const i = this.pairs[p * 2] * 3;
      const j = this.pairs[p * 2 + 1] * 3;
      const q = 1 / reach - 1 / Math.max(this.gaps[p], 1e-3);
      for (let k = 0; k < 3; k++) {
        const d = (at[j + k] - at[i + k]) * q;
        out[i + k] += d;
        out[j + k] -= d;
      }
    }
    flow.fill(0);
    for (let p = 0; p < found; p++) {
      const [i, j] = [this.pairs[p * 2], this.pairs[p * 2 + 1]];
      const q = 1 - this.gaps[p] / reach;
      const alike = this.alike(i, j);
      const drawn = thick * Math.max(0.15, alike) * q;
      const pull = tight * alike * STEP;
      for (let k = 0; k < 3; k++) {
        const [a, b] = [i * 3 + k, j * 3 + k];
        const dv = (speed[b] - speed[a]) * drawn - (out[a] - out[b]) * pull;
        flow[a] += dv;
        flow[b] -= dv;
      }
    }
    return found;
  }

  /** Moves every piece by its speed, settles the crowding, holds it in by `keep`, and sees what speed that comes to. */
  protected move(most: number, keep: (i: number) => void): void {
    const { at, was, speed, count } = this;
    for (let k = 0; k < count * 3; k++) {
      speed[k] = Math.min(most, Math.max(-most, speed[k]));
      was[k] = at[k];
      at[k] += speed[k] * STEP;
    }
    this.relax();
    for (let i = 0; i < count; i++) keep(i);
    for (let k = 0; k < count * 3; k++) speed[k] = (at[k] - was[k]) / STEP;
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
      const alike = this.alike(i, j);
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
}

/** Twelve bits of 0..1 as half floats, which is quicker than working each one out. */
export const HALF = Uint16Array.from({ length: 4097 }, (_, i) => DataUtils.toHalfFloat(i / 4096));
export const half = (v: number): number => HALF[v <= 0 ? 0 : v >= 1 ? 4096 : (v * 4096) | 0];

/** A block of small cubes: how many each way, and half its size in the world. */
export interface Grid { across: number; up: number; deep: number; half: { x: number; y: number; z: number } }

/**
 * Adds every piece to a block of small cubes as a soft ball, so that the middle of a large blob comes to about one.
 * With `weight`, a number for each piece, `weighed` gets the same times that. Runs for every frame over a million
 * cubes and more, so it is written out plainly, without a call or an array in the inner loop.
 */
export function melt({ at, count, reach, [distances]: scratch }: Pieces, { across, up, deep, half: size }: Grid, into: Float32Array, weight?: Float32Array, weighed?: Float32Array): void {
  const wide = reach * 1.2;
  const rx = (wide * across) / size.x / 2;
  const ry = (wide * up) / size.y / 2;
  const rz = (wide * deep) / size.z / 2;
  const full = (reach / CROWDED / wide) ** 3 / (4 * Math.PI * 0.0508);
  // All rows of a piece share the same x distances, and all slices the same y distances.
  // Float64 keeps the original precision until accumulation into the Float32 output.
  if (scratch.x.length < across) scratch.x = new Float64Array(across);
  if (scratch.y.length < up) scratch.y = new Float64Array(up);
  const { x: xx, y: yy } = scratch;
  for (let i = 0; i < count; i++) {
    const x = ((at[i * 3] / size.x + 1) * across) / 2 - 0.5;
    const y = ((at[i * 3 + 1] / size.y + 1) * up) / 2 - 0.5;
    const z = ((at[i * 3 + 2] / size.z + 1) * deep) / 2 - 0.5;
    const w = weight ? weight[i] : 0;
    const lastC = Math.min(deep - 1, Math.floor(z + rz)) | 0;
    const firstB = Math.max(0, Math.ceil(y - ry)) | 0;
    const lastB = Math.min(up - 1, Math.floor(y + ry)) | 0;
    const leftEdge = Math.max(0, Math.ceil(x - rx)) | 0;
    const rightEdge = Math.min(across - 1, Math.floor(x + rx)) | 0;
    for (let a = leftEdge; a <= rightEdge; a++) {
      const dx = (a - x) / rx;
      xx[a] = dx * dx;
    }
    for (let b = firstB; b <= lastB; b++) {
      const dy = (b - y) / ry;
      yy[b] = dy * dy;
    }
    for (let c = Math.max(0, Math.ceil(z - rz)) | 0; c <= lastC; c++) {
      const dz = (c - z) / rz;
      for (let b = firstB; b <= lastB; b++) {
        const left = 1 - dz * dz - yy[b];
        if (left <= 0) continue;
        const row = (c * up + b) * across;
        const span = Math.sqrt(left) * rx;
        const lastA = Math.min(across - 1, Math.floor(x + span) | 0);
        const firstA = Math.max(0, Math.ceil(x - span) | 0);
        // Mercury only needs density. Lava accumulates the heat at the same time.
        if (weighed) {
          for (let a = firstA; a <= lastA; a++) {
            const k = left - xx[a];
            const much = k * k * k * full;
            const index = (row + a) | 0;
            into[index] += much;
            weighed[index] += much * w;
          }
        } else {
          for (let a = firstA; a <= lastA; a++) {
            const k = left - xx[a];
            const index = (row + a) | 0;
            into[index] += k * k * k * full;
          }
        }
      }
    }
  }
}
