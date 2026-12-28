const TAU = Math.PI * 2;
/** The pitches fall into this many groups. */
export const GROUPS = 6;

/** What a pattern may use. */
export interface Heard {
  /** Seconds of turning: runs faster with bigger music. */
  time: number;
  dt: number;
  aspect: number;
  /** How loud each group of pitches is, 0..1, deep to high. */
  groups: number[];
  /** How far each group is the one that somebody sings in, 0..1. */
  voice: number[];
  /** The sound as a curve: now, a moment ago, and a moment before that. */
  waves: Float32Array[];
  /** How loud it was, from now back over a second and a half. */
  levels: number[];
  /** Somebody sings: how strongly, 0..1, how high, -1..1, and 1 as a syllable begins. */
  sings: number;
  height: number;
  struck: number;
  bass: number;
  high: number;
  /** The snare: 1 or -1 at a hit, and gone soon after. */
  jolt: number;
  intensity: number;
  /** From 0 to 1 as a pattern comes on, and back as it goes. */
  grown: number;
  /** 1 normally, less for people who want less motion. */
  calm: number;
}

type Three = readonly [number, number, number];
/** Where on the palette, how far its hue is turned, how light, and how far it is the singer's own colour. */
export interface Paint { tone: number; turn: number; light: number; voice: number }

/** Triangles of one kind. */
class List {
  readonly numbers: Float32Array;
  count = 0;

  constructor(private readonly most: number, stride: number) {
    this.numbers = new Float32Array(most * 3 * stride);
  }

  get full(): boolean {
    return this.count >= this.most;
  }
}

/**
 * Draws as the first consoles did: a list of shaded triangles, already where they belong on the screen, and nothing
 * else. The view is 1 high and `aspect` wide, with its middle at 0, and the eye is a little way before it.
 */
export class Kit {
  /** Numbers for each corner: x, y, how deep, and then its paint and how much it covers. */
  static readonly STRIDE = 8;
  static readonly SOLID = 5000;
  static readonly CLEAR = 1600;
  readonly solid = new List(Kit.SOLID, Kit.STRIDE);
  /** What shows half of what is behind it. */
  readonly clear = new List(Kit.CLEAR, Kit.STRIDE);
  private yaw = [0, 1];
  private tilt = [0, 1];
  private roll = [0, 1];
  private size = 1;

  begin(): void {
    this.solid.count = this.clear.count = 0;
    this.look(0, 0);
  }

  /** From which side everything after this is seen, and how large. */
  look(yaw: number, tilt: number, roll = 0, size = 1): void {
    this.yaw = [Math.sin(yaw), Math.cos(yaw)];
    this.tilt = [Math.sin(tilt), Math.cos(tilt)];
    this.roll = [Math.sin(roll), Math.cos(roll)];
    this.size = size;
  }

  private turned([x, y, z]: Three): Three {
    const [a, c] = [x * this.yaw[1] + z * this.yaw[0], z * this.yaw[1] - x * this.yaw[0]];
    const [b, d] = [y * this.tilt[1] - c * this.tilt[0], c * this.tilt[1] + y * this.tilt[0]];
    return [a * this.roll[1] - b * this.roll[0], a * this.roll[0] + b * this.roll[1], d];
  }

  private corner(list: List, slot: number, [x, y, z]: Three, paint: Paint, cover: number): void {
    const near = this.size / Math.max(0.25, 1 - z * this.size * 0.6);
    const depth = Math.min(0.95, Math.max(0.05, 0.5 - z * this.size * 0.3));
    list.numbers.set([x * near, y * near, depth, paint.tone, paint.turn, paint.light, paint.voice, cover], slot * Kit.STRIDE);
  }

  /** A flat piece with three corners or more. Without paints of their own, the corners are lit by which way it faces. */
  face(points: readonly Three[], paint: Paint | readonly Paint[], cover = 1): void {
    const list = cover < 1 ? this.clear : this.solid;
    const seen = points.map((p) => this.turned(p));
    let paints = paint as readonly Paint[];
    if (!Array.isArray(paint)) {
      const [a, b, c] = seen;
      const [u, v] = [b.map((x, i) => x - a[i]), c.map((x, i) => x - a[i])];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const long = Math.hypot(...n) || 1;
      // The lamp hangs over the left shoulder.
      const lit = Math.abs(n[0] * -0.42 + n[1] * 0.55 + n[2] * 0.72) / long;
      const one = paint as Paint;
      paints = points.map(() => ({ ...one, light: one.light * (0.07 + 1.05 * lit ** 2) }));
    }
    for (let i = 1; i < points.length - 1; i++) {
      if (list.full) return;
      const slot = list.count++ * 3;
      [0, i, i + 1].forEach((k, j) => this.corner(list, slot + j, seen[k], paints[k], cover));
    }
  }

  /** A bar with flat sides between two points, `wide` in every direction. */
  bar(from: Three, to: Three, wide: number, paint: Paint, end = wide): void {
    const along = to.map((v, i) => v - from[i]);
    const main = along.map(Math.abs).indexOf(Math.max(...along.map(Math.abs)));
    const [s, t] = [(main + 1) % 3, (main + 2) % 3];
    const ring = (at: Three, w: number) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => {
      const c = [...at];
      c[s] += p * w;
      c[t] += q * w;
      return c as unknown as Three;
    });
    const [a, b] = [ring(from, wide), ring(to, end)];
    for (let i = 0; i < 4; i++) this.face([a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]], paint);
    this.face(a, paint);
    this.face(b, paint);
  }

  /** A cone or, with `top` above 0, a drum, standing on `foot` along `axis`, and turned by `spin` around it. */
  cone(foot: Three, axis: Three, wide: number, spin: number, paint: Paint, sides = 10, top = 0): void {
    const long = Math.hypot(...axis) || 1;
    const up = axis.map((v) => v / long);
    const side = Math.abs(up[1]) < 0.9 ? [up[2], 0, -up[0]] : [1, 0, 0];
    const flat = Math.hypot(...side);
    const s = side.map((v) => v / flat);
    const t = [up[1] * s[2] - up[2] * s[1], up[2] * s[0] - up[0] * s[2], up[0] * s[1] - up[1] * s[0]];
    const spot = (i: number, w: number, h: number): Three => {
      const a = (i / sides) * TAU + spin;
      return [0, 1, 2].map((k) => foot[k] + axis[k] * h + (s[k] * Math.cos(a) + t[k] * Math.sin(a)) * w) as unknown as Three;
    };
    for (let i = 0; i < sides; i++) {
      const own = i % 2 ? paint : { ...paint, light: paint.light * 0.72, tone: paint.tone - 0.08 };
      this.face(top > 0 ? [spot(i, wide, 0), spot(i + 1, wide, 0), spot(i + 1, wide * top, 1), spot(i, wide * top, 1)] : [spot(i, wide, 0), spot(i + 1, wide, 0), spot(0, 0, 1)], own);
    }
    this.face(Array.from({ length: sides }, (_, i) => spot(i, wide, 0)), { ...paint, light: paint.light * 0.6 });
    if (top > 0) this.face(Array.from({ length: sides }, (_, i) => spot(i, wide * top, 1)), paint);
  }
}

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const chance = (n: number, salt: number): number => { const v = Math.sin(n * 12.9898 + salt * 78.233) * 43758.5453; return v - Math.floor(v); };
const at = (wave: Float32Array, x: number): number => wave[Math.min(wave.length - 1, Math.max(0, Math.floor(x * wave.length)))];
/** The same joined up into a loop: 0 and 1 are one place. */
const loop = (wave: Float32Array, x: number): number => {
  const u = x - Math.floor(x);
  const k = Math.max(0, (u - 0.8) / 0.2);
  return mix(at(wave, u * 0.8 + 0.2), at(wave, u * 0.8 - 0.6), k * k * (3 - 2 * k));
};
const paint = (tone: number, turn: number, light: number, voice = 0): Paint => ({ tone, turn, light: light * (1 + 0.25 * voice), voice });

/** How loud each group of pitches is. */
export function loudness(spectrum: Float32Array): number[] {
  const each = (spectrum.length - 4) / GROUPS;
  return Array.from({ length: GROUPS }, (_, g) => {
    let [sum, most] = [0, 0];
    const [from, to] = [Math.round(1 + g * each), Math.round(1 + (g + 1) * each)];
    for (let i = from; i < to; i++) { sum += spectrum[i]; most = Math.max(most, spectrum[i]); }
    return 0.5 * (sum / (to - from)) + 0.5 * most;
  });
}

/** How far each group is the one with the voice in it, for a voice that stands `height` high, -1..1. */
export function sharesOfVoice(height: number, sings: number): number[] {
  const where = ((height + 1) / 2) * (GROUPS - 1);
  return Array.from({ length: GROUPS }, (_, g) => sings * Math.exp(-((g - where) ** 2) * 2.2));
}

/** A pipe that finds its way through a lattice, always at right angles. */
export class Pipe {
  joints: { at: Three; thick: number; voice: number }[] = [];
  private seed = 0;
  private way: Three = [1, 0, 0];
  private stuck = false;
  private owed = 0;

  begin(seed: number): void {
    this.seed = (seed % 997) * 31;
    const from: Three = [Math.floor(chance(this.seed, 1) * 7) - 3, Math.floor(chance(this.seed, 2) * 5) - 2, Math.floor(chance(this.seed, 3) * 5) - 2];
    this.joints = [{ at: from, thick: 0.4, voice: 0 }];
    this.way = [from[0] > 0 ? -1 : 1, 0, 0];
    this.stuck = false;
    this.owed = 0;
  }

  /** How far the last piece has come, 0..1. */
  get part(): number {
    return this.stuck ? 1 : this.owed;
  }

  /** Goes on by so many pieces, less than one at a time. */
  grow(pieces: number, thick: number, voice = 0): void {
    this.owed += Math.min(1, pieces);
    if (this.owed < 1 || this.stuck || this.joints.length > 70) return;
    this.owed -= 1;
    const { at: here } = this.joints[this.joints.length - 1];
    const taken = new Set(this.joints.map((j) => j.at.join()));
    const n = this.seed + this.joints.length;
    const ways: Three[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    const free = ways.filter((w) => {
      const to = here.map((v, i) => v + w[i]);
      return Math.abs(to[0]) <= 5 && Math.abs(to[1]) <= 3 && Math.abs(to[2]) <= 3 && !taken.has(to.join());
    });
    if (!free.length) { this.stuck = true; return; }
    const straight = free.find((w) => w.join() === this.way.join());
    this.way = straight && chance(n, 4) < 0.55 ? straight : free[Math.floor(chance(n, 5) * free.length)];
    this.joints.push({ at: here.map((v, i) => v + this.way[i]) as unknown as Three, thick, voice });
  }
}

type Draw = (k: Kit, h: Heard) => void;
export interface Pattern {
  name: string;
  make: () => Draw;
  /** How the trails move: how much larger they get in a second, and by how much they turn. */
  grows?: number;
  turns?: number;
}

export const PATTERNS: readonly Pattern[] = [
  {
    // Three rings of turning squares: what is heard now, and twice what was heard just before.
    name: 'squares', grows: 0.55, turns: 0.25,
    make: () => (k, h) => {
      k.look(0.35 * Math.sin(h.time * 0.31), 0.5 * Math.sin(h.time * 0.23), h.time * 0.12, h.grown);
      for (let ring = 2; ring >= 0; ring--) {
        const count = 18 + ring * 6;
        for (let i = 0; i < count; i++) {
          const x = i / count;
          const g = Math.floor(x * GROUPS);
          const voice = h.voice[g];
          const a = (x + 0.004 * h.jolt * (ring - 1)) * TAU + h.time * (ring % 2 ? -0.24 : 0.17);
          const r = 0.15 + ring * 0.12 + loop(h.waves[ring], x) * 0.055 + 0.05 * voice * (0.6 + 1.2 * h.struck);
          const size = (0.016 + 0.018 * h.groups[g] + 0.006 * ring) * (1 + voice * (0.7 + 1.1 * h.struck));
          const flip = h.time * 1.7 + x * TAU * 2 + ring;
          const [out, across]: [Three, Three] = [[Math.cos(a), Math.sin(a), 0], [-Math.sin(a) * Math.cos(flip), Math.cos(a) * Math.cos(flip), Math.sin(flip)]];
          const mid = out.map((v) => v * r);
          const p = (u: number, v: number): Three => mid.map((c, j) => c + (out[j] * u + across[j] * v) * size) as unknown as Three;
          k.face([p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], paint(0.78 - ring * 0.12, ring * -0.7 + x * 0.6, 0.45 + 0.55 * h.groups[g], voice));
        }
      }
    },
  },
  {
    // A sweep goes round, and leaves the tune behind it on the dial.
    name: 'radar', grows: 0.12,
    make: () => {
      let from = 0;
      return (k, h) => {
        k.look(0.2 * Math.sin(h.time * 0.2), -0.55 + 0.15 * Math.sin(h.time * 0.27), 0, h.grown * 1.05);
        const swept = h.time * 1.15;
        if (Math.abs(swept - from) > 0.5) from = swept - 0.03;
        const steps = 5;
        const spoke = (a: number, r: number, z = 0): Three => [Math.cos(-a) * r, Math.sin(-a) * r, z];
        // The arm, coloured by how loud each group is from the middle out.
        for (let s = 0; s < steps; s++) {
          const [a, b] = [mix(from, swept, s / steps) - 0.02, mix(from, swept, (s + 1) / steps) + 0.005];
          for (let g = 0; g < GROUPS; g++) {
            const [r, q] = [0.05 + g * 0.057, 0.05 + (g + 0.9) * 0.057];
            const p = paint(0.35 + 0.1 * g, g * 0.16 - 0.4, 0.06 + 0.8 * h.groups[g] ** 1.5, 0);
            k.face([spoke(a, r), spoke(a, q), spoke(b, q), spoke(b, r)], [p, p, p, p]);
          }
          if (h.sings > 0.08) {
            const r = 0.05 + 0.057 * (GROUPS - 0.5) * (h.height + 1) / 2;
            const wide = 0.028 * h.sings * (1 + h.struck) + 0.012;
            const p = paint(0.8, 0, 1.05, 1);
            k.face([spoke(a, r, 0.02), spoke(a, r + wide * 1.6, 0.02), spoke(b, r + wide * 1.6, 0.02), spoke(b, r, 0.02)], [p, p, p, p]);
          }
        }
        from = swept;
        // The dial.
        for (let g = 1; g <= GROUPS; g++) {
          const r = 0.05 + g * 0.057 - 0.007;
          const p = paint(0.5, g * 0.12, 0.16 + 0.25 * h.groups[g - 1], 0);
          for (let i = 0; i < 36; i++) {
            const [a, b] = [(i / 36) * TAU, ((i + 0.55) / 36) * TAU];
            k.face([spoke(a, r, -0.02), spoke(a, r + 0.004, -0.02), spoke(b, r + 0.004, -0.02), spoke(b, r, -0.02)], [p, p, p, p]);
          }
        }
        // The rim is the sound, and stands up off the dial.
        const count = 72;
        for (let i = 0; i < count; i++) {
          const [x, y] = [i / count, (i + 1) / count];
          const [u, v] = [0.43 + loop(h.waves[0], x) * 0.045, 0.43 + loop(h.waves[0], y) * 0.045];
          const tall = 0.03 + 0.08 * h.groups[Math.floor(x * GROUPS)] + 0.1 * h.voice[Math.floor(x * GROUPS)] * (0.6 + h.struck);
          k.face([spoke(x * TAU, u), spoke(y * TAU, v), spoke(y * TAU, v, tall), spoke(x * TAU, u, tall)], paint(0.72, x * 1.2 - 0.6, 0.9, h.voice[Math.floor(x * GROUPS)]));
        }
        // Whoever sings stands on the sweep as a beacon.
        if (h.sings > 0.08) {
          const r = 0.06 + 0.057 * (GROUPS - 0.5) * (h.height + 1) / 2;
          k.cone(spoke(swept, r), [0, 0, (0.12 + 0.12 * h.struck) * h.sings], 0.035 + 0.05 * h.sings, h.time * 3, paint(0.8, 0, 1, 1), 6);
        }
      };
    },
  },
  {
    // Six cones in a turning row.
    name: 'cones', grows: 0.35,
    make: () => (k, h) => {
      k.look(0.95 * Math.sin(h.time * 0.42), 0.32 + 0.22 * Math.sin(h.time * 0.3), 0.12 * Math.sin(h.time * 0.21), h.grown);
      for (let g = 0; g < GROUPS; g++) {
        const loud = h.groups[g] * 0.62 + 0.34 + 0.42 * h.voice[g] * (0.7 + 0.6 * h.struck);
        const x = (g - 2.5) * 0.27;
        const way = g % 2 ? -1 : 1;
        const lean = 0.35 * Math.sin(h.time * 0.9 + g);
        const tall = 0.5 * loud;
        const axis: Three = [Math.sin(lean) * tall, way * Math.cos(lean) * tall, 0];
        k.cone([x - axis[0] / 2, -axis[1] / 2, 0.05 * h.jolt * way], axis, 0.06 + 0.13 * loud, h.time * (1.2 + g * 0.25) * way, paint(0.45 + g * 0.07, g * 0.28 - 0.7, 0.5 + 0.5 * loud, h.voice[g]), 9);
      }
    },
  },
  {
    // Six pillars side by side, and six more hanging below.
    name: 'pillars', grows: 0.6,
    make: () => (k, h) => {
      k.look(0.62 * Math.sin(h.time * 0.3), -0.22 + 0.16 * Math.sin(h.time * 0.37), 0.06 * Math.sin(h.time * 0.5), h.grown);
      const wide = Math.min(0.24, h.aspect * 0.135);
      for (let g = 0; g < GROUPS; g++) {
        const tall = 0.1 + 0.22 * h.groups[g] ** 1.3 + 0.17 * h.voice[g] * (0.8 + 0.4 * h.struck);
        const x = (g - 2.5) * wide;
        const p = paint(0.5 + 0.06 * g, g * 0.3 - 0.8, 0.55 + 0.45 * h.groups[g], h.voice[g]);
        const thick = wide * (0.32 + 0.14 * h.voice[g]);
        for (const way of [1, -1]) {
          k.cone([x, way * 0.02, 0], [0, way * tall, 0], thick, h.time * 0.7 * way + g, way > 0 ? p : { ...p, light: p.light * 0.4 }, 6, 0.86);
        }
      }
    },
  },
  {
    name: 'pipes', grows: 0.04,
    make: () => {
      const pipe = new Pipe();
      let since = Infinity;
      let round = 0;
      let aim = [0, 0, 0];
      return (k, h) => {
        since += h.dt;
        if (since > 5.5) { pipe.begin(++round); since = 0; }
        pipe.grow(h.dt * (5 + 6 * h.intensity + 7 * h.sings) * (0.5 + 0.5 * h.calm), 0.17 + 0.13 * h.bass + 0.1 * h.sings, h.struck > 0.3 ? h.sings : 0);
        k.look(h.time * 0.2, 0.35 + 0.2 * Math.sin(h.time * 0.23), 0, h.grown * 0.115);
        const last = pipe.joints.length - 1;
        // The view follows the middle of it.
        const middle = [0, 1, 2].map((j) => pipe.joints.reduce((sum, p) => sum + p.at[j], 0) / (last + 1));
        aim = since === 0 ? middle : aim.map((v, j) => mix(v, middle[j], 1 - Math.exp(-h.dt * 1.5)));
        const joints = pipe.joints.map((p) => ({ ...p, at: p.at.map((v, j) => v - aim[j]) as unknown as Three }));
        joints.forEach(({ at: here, thick, voice }, i) => {
          // The sound runs along it from the newest piece back.
          const wave = Math.abs(at(h.waves[0], Math.min(1, (last - i) / 30)));
          const wide = thick * (0.8 + 0.22 * wave);
          const p = paint(0.42 + 0.3 * h.groups[i % GROUPS], i * 0.045 - 0.6, 0.55 + 0.2 * h.groups[i % GROUPS], Math.max(voice * 0.9, i > last - 4 ? h.sings : 0));
          if (i < last || last === 0) k.bar(here.map((v, j) => v - (j === 0 ? wide * 1.12 : 0)) as unknown as Three, here.map((v, j) => v + (j === 0 ? wide * 1.12 : 0)) as unknown as Three, wide * 1.12, p);
          if (i > 0) {
            const before = joints[i - 1].at;
            const part = i === last ? pipe.part : 1;
            k.bar(before, before.map((v, j) => mix(v, here[j], Math.max(0.02, part))) as unknown as Three, wide * 0.72, p);
          }
        });
        // Its head is a gem, and the singer when there is one.
        const [end, back] = [joints[last].at, joints[Math.max(0, last - 1)].at];
        const head = end.map((v, j) => mix(back[j], v, pipe.part)) as unknown as Three;
        const big = 0.4 + 0.3 * h.bass + 1.1 * h.sings * (0.85 + 0.3 * h.struck);
        for (const way of [1, -1]) k.cone(head, [0, way * big * 1.2, 0], big, h.time * 2, paint(0.9, 0, 1, h.sings), 4);
      };
    },
  },
  {
    // A tall tunnel in all colours, the same on both sides. Each fold is as wide as it was loud.
    name: 'tunnel', grows: 0.35,
    make: () => (k, h) => {
      k.look(0, 0, 0.1 * Math.sin(h.time * 0.23), h.grown);
      const folds = 26;
      const far = h.time * 0.9;
      const part = far - Math.floor(far);
      const edge = (n: number, y: number, side: number): Three => {
        const near = ((n - part + 1) / folds) ** 1.9;
        const loud = h.levels[Math.min(h.levels.length - 1, Math.max(0, Math.floor((1 - near) * h.levels.length)))];
        const bow = 1 - (y * 0.9) ** 2;
        return [side * (0.012 + near * (0.4 + 0.55 * loud) * bow * Math.min(1.3, h.aspect)), y * 0.66, near * 0.5 - 0.5];
      };
      for (let n = 0; n < folds - 1; n++) {
        const id = n + Math.floor(far);
        const near = (n + 1 - part) / folds;
        const g = Math.floor((1 - near) * GROUPS * 0.999);
        const voice = h.sings * Math.exp(-(((near - 0.25 - 0.5 * (1 - (h.height + 1) / 2)) * 6) ** 2));
        const p = paint(0.62, id * 0.42, (0.32 + 0.4 * h.groups[Math.max(0, g)]) * Math.min(1, near * 3 + 0.15) * (id % 2 ? 1 : 0.78), Math.min(1, voice));
        for (const side of [-1, 1]) {
          for (let s = 0; s < 8; s++) {
            const [y, z] = [s / 4 - 1, (s + 1) / 4 - 1];
            const dim = (v: number): Paint => ({ ...p, light: p.light * (1 - 0.75 * Math.abs(v)) });
            k.face([edge(n, y, side), edge(n + 1, y, side), edge(n + 1, z, side), edge(n, z, side)], [dim(y), dim(y), dim(z), dim(z)]);
          }
        }
      }
      // The glow in the middle.
      const wide = 0.02 + 0.09 * h.levels[0] + 0.15 * h.sings * (0.55 + 1.1 * h.struck);
      const [core, rim] = [paint(0.95, 0, 0.9, h.sings), paint(0.7, 0, 0, h.sings)];
      for (const side of [-1, 1]) {
        for (const way of [-1, 1]) k.face([[0, 0, 0.1], [0, way * (0.3 + 0.2 * h.levels[0]), 0.1], [side * wide, 0, 0.1]], [core, rim, rim], 0.99);
      }
    },
  },
  {
    // Six rows of see-through sails, and their reflection.
    name: 'sails', grows: 0.25,
    make: () => (k, h) => {
      k.look(0.5 * Math.sin(h.time * 0.3), 0.3 + 0.12 * Math.sin(h.time * 0.41), 0, h.grown);
      const count = 7;
      const span = Math.min(1.25, h.aspect * 0.7);
      for (let g = 0; g < GROUPS; g++) {
        const z = (g - 2.5) * 0.24;
        for (let i = 0; i < count; i++) {
          const x = ((i + 0.5 * (g % 2)) / (count - 0.5) - 0.5) * 2 * span + 0.05 * Math.sin(h.time * 0.6 + g);
          const middle = Math.exp(-((x / span) ** 2) * 1.5);
          const wave = Math.abs(at(h.waves[0], (i + 0.5) / count));
          const tall = 0.09 + (0.3 * h.groups[g] * (0.55 + 0.6 * wave) + 0.36 * h.voice[g] * (0.8 + 0.4 * h.struck)) * middle;
          const [w, lean] = [span / count * (1.25 + 0.4 * h.voice[g]), 0.05 * h.jolt * (g % 2 ? 1 : -1)];
          const top = paint(0.68, g * 0.5 - 1.2, 1, h.voice[g]);
          const foot = { ...top, tone: 0.5, light: 0.22 };
          k.face([[x - w, 0, z], [x + w, 0, z], [x + lean, tall, z]], [foot, foot, top], 0.55);
          k.face([[x - w, -0.012, z], [x + w, -0.012, z], [x + lean, -tall * 0.8 - 0.012, z]], [{ ...foot, light: 0.12 }, { ...foot, light: 0.12 }, { ...top, light: 0.3 }], 0.55);
        }
      }
    },
  },
  {
    // A disc of fans that opens like a flower. Its rim is the sound.
    name: 'fan', grows: 0.6, turns: -0.3,
    make: () => (k, h) => {
      k.look(0.5 * Math.sin(h.time * 0.33), 0.75 + 0.35 * Math.sin(h.time * 0.27), h.time * 0.2, h.grown);
      const count = 48;
      for (let layer = 2; layer >= 0; layer--) {
        for (let i = 0; i < count; i++) {
          const x = i / count;
          const g = Math.floor(x * GROUPS);
          const voice = h.voice[g];
          const petal = Math.abs(Math.sin(x * GROUPS * Math.PI));
          const spin = (layer % 2 ? -1 : 1) * h.time * 0.15 + layer * 0.35;
          const rim = (0.12 + layer * 0.085 + 0.17 * h.groups[g] * petal + 0.05 * loop(h.waves[layer], x)) * (1 + voice * petal * (0.45 + 0.25 * h.struck));
          const lift = 0.22 * petal * h.groups[g] + 0.12 * (2 - layer) + 0.14 * voice * petal;
          const [a, b] = [x * TAU + spin, (x + 0.9 / count) * TAU + spin];
          const p = paint(0.55 + 0.1 * (2 - layer), layer * 0.55 + x * 0.9 - 0.8, 0.35 + 0.65 * h.groups[g], voice);
          const heart = { ...p, light: 0.05, tone: 0.4 };
          const outer = { ...p, light: p.light * (0.55 + 0.45 * (i % 2)) };
          k.face([[0, 0, 0.06 * (2 - layer)], [Math.cos(a) * rim, Math.sin(a) * rim, lift], [Math.cos(b) * rim, Math.sin(b) * rim, lift]], [heart, outer, outer]);
        }
      }
    },
  },
  {
    // Sixty-four diamonds that lie over each other like scales.
    name: 'scales', grows: 0.4,
    make: () => (k, h) => {
      k.look(0, 0, 0.09 * Math.sin(h.time * 0.2), h.grown);
      const step = Math.min(0.2, h.aspect * 0.115);
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const [cx, cy] = [(x - 3.5 + 0.5 * (y % 2) - 0.25) * step, (y - 3.5) * step * 0.62];
          // Deep in the middle, high at the rim.
          const out = Math.hypot(cx, cy * 1.4) / (step * 4.6);
          const g = Math.min(GROUPS - 1, Math.floor(out * GROUPS));
          const loud = h.groups[g];
          const size = step * (0.22 + 0.62 * loud + 0.5 * h.voice[g] * (0.8 + 0.5 * h.struck));
          const breathe = 0.75 + 0.25 * Math.sin(h.time * 1.3 - out * 6);
          const p = paint(0.5 + 0.3 * loud, out * 2.2 - h.time * 0.25 % TAU, (0.35 + 0.65 * loud) * breathe, h.voice[g]);
          const [mid, dark] = [{ ...p, tone: Math.min(0.95, p.tone + 0.12) }, { ...p, light: p.light * 0.25 }];
          const z = 0.1 * loud + 0.2 * h.voice[g];
          const tips: Three[] = [[cx, cy + size * 1.25, z], [cx + size, cy, z], [cx, cy - size * 1.25, z], [cx - size, cy, z]];
          tips.forEach((tip, i) => k.face([[cx, cy, z], tip, tips[(i + 1) % 4]], [mid, i % 2 ? dark : p, i % 2 ? p : dark], 0.62));
        }
      }
    },
  },
  {
    // Diamonds in rings in diamonds, as on the television sets of 1976, that open from the middle.
    name: 'nested', grows: 0.3,
    make: () => (k, h) => {
      k.look(0, 0, h.time * 0.08, h.grown);
      const count = 9;
      const far = h.time * 0.55;
      const part = far - Math.floor(far);
      const corners = 40;
      for (let n = count - 1; n >= 0; n--) {
        const id = Math.floor(far) - n;
        const out = (n + part) / count;
        const g = Math.min(GROUPS - 1, Math.floor(out * GROUPS));
        // Even ones are diamonds and odd ones are round, and each turns against the next.
        const sharp = ((id % 2) + 2) % 2 ? 2 : 1;
        const spin = (sharp === 1 ? 1 : -1) * h.time * 0.1;
        const size = 0.05 + 0.6 * out ** 1.15;
        const wide = 0.009 + 0.02 * h.groups[g] + 0.03 * h.voice[g] * (0.8 + 0.6 * h.struck);
        const p = paint(0.45 + 0.35 * h.groups[g], id * 0.7, (0.45 + 0.5 * h.groups[g]) * Math.min(1, (1 - out) * 4) * Math.min(1, out * 6), h.voice[g]);
        const spot = (i: number, w: number): Three => {
          const a = (i / corners) * TAU;
          const [c, s] = [Math.cos(a), Math.sin(a)];
          const r = (size + w) / (Math.abs(c) ** sharp + Math.abs(s) ** sharp) ** (1 / sharp) + 0.035 * loop(h.waves[0], i / corners) * out;
          return [Math.cos(a + spin) * r, Math.sin(a + spin) * r, 0.25 * (1 - out)];
        };
        for (let i = 0; i < corners; i++) {
          const inner = { ...p, light: p.light * 0.4 };
          k.face([spot(i, -wide), spot(i + 1, -wide), spot(i + 1, wide), spot(i, wide)], [inner, inner, p, p]);
        }
      }
    },
  },
];

/** The next pattern after `now`. Goes through them in an order of its own, never the same twice in a row. */
export function nextPattern(now: number, turn: number): number {
  const step = 1 + Math.floor(chance(turn, 6) * (PATTERNS.length - 1));
  return (now + step) % PATTERNS.length;
}
