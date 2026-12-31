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
  /** Spectrum levels for individual meter columns. */
  spectrum: Float32Array;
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
  /** Strength of the last kick and seconds since it landed. */
  kick: number;
  kickAge: number;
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
  const each = spectrum.length / GROUPS;
  return Array.from({ length: GROUPS }, (_, g) => {
    let [sum, most] = [0, 0];
    const [from, to] = [Math.round(g * each), Math.round((g + 1) * each)];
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

/** A kick travels from the first row of blocks to the last, then leaves them standing apart. */
function kickAt(h: Heard, out: number): number {
  const t = (h.kickAge - 0.22 * out) / 0.18;
  return t > 0 && t < 1 ? h.kick * Math.sin(Math.PI * t) ** 2 : 0;
}

/** A cut tile with a dark foot, four pitched faces and a travelling highlight.
 * The foot and crown are in the same tilted plane as their pattern. */
function tile(k: Kit, rim: readonly [Three, Three, Three, Three], top: Three, depth: number, p: Paint, shine: number): void {
  const facets = [1, 0.43, 0.22, 0.7];
  const base: Three[] = rim.map(([x, y, z]) => [x, y, z - depth]);
  const foot = { ...p, light: p.light * 0.045 };
  const side = { ...p, light: p.light * 0.32 };
  const glint = paint(1.3, 0, 0.45 + shine, p.voice * 0.4);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const light = p.light * facets[i];
    const edge = { ...p, light };
    const shade = { ...p, light: light * 0.58 };
    const tip = i === 0 ? glint : { ...p, light: light * 1.5 };
    k.face([base[i], base[j], rim[j], rim[i]], [foot, foot, side, i % 2 ? side : edge]);
    k.face([rim[i], rim[j], top], [edge, shade, tip]);
  }
}

/** Coordinates on one of the turntables. */
const polar = (a: number, r: number, z: number): Three => [Math.cos(a) * r, Math.sin(a) * r, z];

export const PATTERNS: readonly Pattern[] = [
  {
    // One continuous bank of LED meters. A held peak floats above each falling column.
    name: 'squares', grows: 0.1,
    make: () => {
      const count = 76;
      const bars = new Float32Array(count);
      const peaks = new Float32Array(count);
      const held = new Float32Array(count);
      return (k, h) => {
        const t = h.time;
        const spin = 0.32 * t + 0.8;
        const snap = Math.abs(h.jolt);
        const turns = 1.87 + 0.19 * Math.sin(0.43 * t) * h.calm;
        const start = 0.062, end = 0.411;
        // Leave enough space for a fully raised column on the near edge.
        const fit = Math.min(1 - 0.115 * h.calm, h.aspect * (1 - 0.16 * h.calm));
        const pitch = 0.61 + 0.30 * h.height;
        // Keep the camera above the platter. The curl rotates underneath the rising columns.
        const tilt = 0.58 + 0.21 * Math.sin(t * 0.59);
        k.look(0.31 * Math.sin(t * 0.48) * h.calm, -tilt * h.calm, 0, fit * h.grown);
        for (let i = 0; i < count; i++) {
          // Square-root spacing keeps the width of the lights even through the tight inner turn.
          const x = (i + 0.5) / count;
          const radius = Math.sqrt(mix(start * start, end * end, x));
          const arc = (radius - start) / (end - start);
          const a = arc * TAU * turns;
          const phase = a * 2 - 1.25 * t;
          const bend = 0.039 * Math.sin(phase) + 0.023 * Math.sin(a * 3 + 0.79 * t);
          const taper = Math.min(1, 0.26 + (1 - x) * 6, 0.55 + x * 4);
          const r = radius + bend * Math.min(1, arc * 2.5, 0.55 + 2 * (1 - arc)) * h.calm;
          const z = (0.046 * Math.sin(a - t) - 0.098) * h.calm;
          const band = x * (h.spectrum.length - 1);
          const n = Math.floor(band);
          const level = mix(h.spectrum[n], h.spectrum[n + 1], band - n);
          const voice = h.sings * Math.exp(-(((x - pitch) / 0.098) ** 2));
          const pulse = kickAt(h, x);
          const sound = 0.4 * level + 0.16 * h.levels[Math.floor(x * h.levels.length)] + 0.64 * voice;
          const target = Math.min(1, 0.175 + sound + h.calm * (0.32 * h.struck * voice + 0.59 * pulse));
          // Fast attack, short release and a separate peak hold, in seconds.
          const follow = 1 - Math.exp(-h.dt / (target > bars[i] ? 0.023 : 0.087));
          bars[i] = mix(bars[i], target, follow);
          if (bars[i] >= peaks[i]) {
            peaks[i] = bars[i];
            held[i] = 0.14;
          } else if (held[i] > 0) held[i] -= h.dt;
          else peaks[i] = Math.max(bars[i], peaks[i] - 1.45 * h.dt);

          // The coil keeps moving sideways as each column rises above it.
          const stroke = 0.055 * pulse + 0.065 * voice * h.struck;
          const rise = (value: number) => 0.017 + h.calm * (0.235 * value ** 2 + stroke);
          const top = z + rise(bars[i]);
          const dx = Math.cos(a + spin), dy = Math.sin(a + spin);
          // Use four fifths of the angle between adjacent columns.
          const width = 0.8 * TAU * turns * (end + start) / (4 * count * radius);
          const step = 0.0149 * taper;
          const corner = (at: number, w: number, height: number): Three => {
            const distance = r + (at - 1.45) * step;
            // Ease tall peaks at the rim to keep the tips visible in a square frame.
            const d = distance < 0.415 ? distance : 0.415 + 0.048 * Math.tanh((distance - 0.415) / 0.048);
            return [(dx - dy * w) * d, (dy + dx * w) * d, height];
          };
          const light = (at: number, thick: number, p: Paint, height = top) => {
            const edge = { ...p, light: p.light * 0.75 };
            k.face([corner(at, -width, height), corner(at, width, height),
              corner(at + thick, width, height), corner(at + thick, -width, height)], [edge, edge, p, p]);
          };
          const size = 10 * bars[i];
          const colour = 0.9 - 0.36 * arc;
          // Close the top behind the LED slots. The walls run down to the same moving base.
          const rim = (height: number) => [corner(0, -width, height), corner(0, width, height),
            corner(size, width, height), corner(size, -width, height)];
          const foot = rim(z), lip = rim(top - 0.001);
          const side = paint(colour, -2.25 * arc, 0.18 + 0.08 * pulse, voice);
          const base = { ...side, light: 0.008 };
          const bed = { ...side, light: 0.024 };
          k.face(lip, [bed, bed, bed, bed]);
          for (let j = 0; j < 4; j++) {
            const next = (j + 1) % 4;
            const bright = { ...side, light: side.light * (j % 2 ? 0.66 : 1.15) };
            const shadow = { ...bright, light: bright.light * 0.32 };
            k.face([foot[j], foot[next], lip[next], lip[j]], [base, base, shadow, bright]);
          }
          // Meter ticks on the outward face are revealed in order as the column extends.
          for (let j = 1; j <= 5; j++) {
            const from = z + j * 0.042;
            const to = Math.min(top - 0.004, from + 0.009);
            if (from >= to) break;
            const inset = width * 0.86;
            const tick = paint(colour + j * 0.027, -2.25 * arc, 0.11 + j * 0.085 + 0.22 * pulse, voice);
            const edge = size + 0.055;
            k.face([corner(edge, -inset, from), corner(edge, inset, from), corner(edge, inset, to),
              corner(edge, -inset, to)], [tick, tick, tick, tick]);
          }
          for (let j = 0; j < size; j++) {
            const bright = 0.43 + 0.29 * level + 0.32 * (j / 10) + 0.14 * pulse + 0.24 * voice;
            light(j, 0.8 * Math.min(1, size - j), paint(colour + j * 0.014 + 0.22 * pulse * j / 10, -2.25 * arc + 0.08 * j, bright, voice));
          }
          // On the snare the peak lights spring one tick ahead, leaving the measured peaks intact.
          light(10 * peaks[i] + 0.42 + snap, 0.51, paint(1.14, 0, 0.62 + 0.58 * pulse, voice * 0.44), z + rise(peaks[i]) + 0.008 * snap);
        }
      };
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
    // Separate diamond facets. The tune climbs from row to row while a kick pushes out from the centre.
    name: 'scales', grows: 0.4,
    make: () => (k, h) => {
      // A rolling bank of diamond keys. Pitch raises a row, and kicks travel across it in circles.
      const bend = Math.sin(h.time * 0.48);
      k.look(0.26 * bend * h.calm, (0.29 + 0.22 * Math.sin(h.time * 0.36)) * h.calm, 0.12 * bend, h.grown);
      const step = Math.min(0.205, h.aspect * 0.116);
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const cx = (x - 3.5 + 0.5 * (y % 2) - 0.25) * step;
          const cy = (y - 3.5) * step * 0.72;
          const out = Math.hypot(cx, cy * 1.25) / (step * 4.6);
          const g = Math.min(GROUPS - 1, Math.floor(out * GROUPS));
          const loud = h.groups[g];
          const pulse = kickAt(h, out);
          const lead = h.sings * Math.exp(-((y - 3.5 - h.height * 3) ** 2) * 0.9);
          // The lead row is already raised. Send the full kick through the rows around it.
          const strike = pulse * (1 - 0.78 * lead);
          const phase = x * 0.83 - h.time * 1.26 + y * 0.45;
          const swell = Math.sin(phase);
          const shine = Math.max(0, Math.cos(phase)) ** 6;
          const z = -0.04 + (0.11 * swell + 0.11 * lead * (1 + h.struck * 0.18) + 0.12 * strike) * h.calm;
          const size = step * (0.26 + 0.084 * loud + 0.052 * lead + 0.038 * strike);
          const lean = 0.034 * Math.cos(phase) * h.calm;
          const rim: [Three, Three, Three, Three] = [[cx, cy + size * 1.15, z], [cx + size, cy, z + lean],
            [cx, cy - size * 1.15, z], [cx - size, cy, z - lean]];
          const light = (0.5 + 0.45 * loud + 0.25 * shine + 0.3 * strike) * (1 - 0.32 * lead);
          const face = paint(0.75 + 0.12 * loud + 0.18 * strike, (-3.36 + y * 0.44 + 0.7 * swell) * (1 - strike), light, lead);
          const peak: Three = [cx + lean * 0.35, cy + 0.2 * size * swell, z + size * 0.8];
          tile(k, rim, peak, 0.105 + 0.08 * strike + 0.06 * lead, face, shine * 0.7 + strike * 0.4);
          // A small spark lifts clear of the point as the kick passes underneath it.
          if (pulse > 0) {
            const [a, b, c] = peak;
            const r = 0.014 * pulse;
            const tip = c + 0.096 * pulse;
            const spark = paint(1.3, 0, 1.6 * pulse);
            k.face([[a, b + r * 1.8, tip], [a - r, b, tip], [a, b - r, tip], [a + r, b, tip]], spark);
          }
          // A band of gold on the rising keys, just below their cut faces.
          const edge = paint(1.28, 0, 0.24 + strike * 0.65 + lead * 0.41);
          for (const i of [1, 2]) {
            const low = ([a, b, c]: Three): Three => [a, b - 0.003, c - 0.01 - 0.01 * pulse];
            k.face([rim[i], rim[i + 1], low(rim[i + 1]), low(rim[i])], edge);
          }
        }
      }
    },
  },
  {
    // Diamonds in rings in diamonds, as on the television sets of 1976, that open from the middle.
    name: 'nested', grows: 0.3,
    make: () => (k, h) => {
      // Look through a stack of counter-rotating collars. Each new one starts at the far end.
      k.look(0.19 * Math.sin(h.time * 0.38) * h.calm, 0.16 * Math.cos(h.time * 0.45) * h.calm, h.time * 0.08, 0.8 + 0.2 * h.grown);
      const count = 10;
      const far = h.time * 0.52;
      const part = far - Math.floor(far);
      const corners = 32;
      for (let n = count - 1; n >= 0; n--) {
        const id = Math.floor(far) - n;
        const out = (n + part) / count;
        const g = Math.min(GROUPS - 1, Math.floor(out * GROUPS));
        const sharp = id % 2 ? 2 : 1;
        const spin = (sharp === 1 ? 1 : -1) * h.time * 0.16 + id * 0.36;
        // Let the outgoing pattern clear the centre before the inner collars arrive.
        const open = Math.min(1, Math.max(0, (h.grown * 1.5 - (1 - out)) * 2));
        if (open === 0) continue;
        const pulse = kickAt(h, out) * open;
        const size = 0.014 + 0.635 * out + 0.022 * pulse;
        const wide = open * Math.min(size * 0.35, 0.008 + 0.01 * h.groups[g] + 0.02 * h.voice[g] * (0.7 + 0.7 * h.struck));
        const fade = open * Math.min(1, (1 - out) * 5, out * 7);
        const z = 0.83 * out - 0.58 + 0.085 * pulse;
        const spot = (i: number, w: number, dz = 0): Three => {
          const a = i / corners * TAU;
          const r = (size + w) / (Math.abs(Math.cos(a)) ** sharp + Math.abs(Math.sin(a)) ** sharp) ** (1 / sharp)
            + 0.023 * loop(h.waves[0], i / corners) * out;
          return polar(a + spin, r, z + dz);
        };
        for (let i = 0; i < corners; i++) {
          const gap = sharp === 1 ? 0 : 0.09;
          const a = i + gap, b = i + 1 - gap;
          const shine = Math.max(0, Math.cos(2 * i * TAU / corners + spin * 3)) ** 6;
          const p = paint(0.77 + 0.1 * h.groups[g], id * 1.02 % TAU, (0.42 + 0.4 * h.groups[g] + shine * 0.56) * fade, h.voice[g]);
          const inner = { ...p, light: p.light * 0.31 };
          const shadow = { ...p, light: p.light * 0.045 };
          const edge = paint(1.25, 0, (0.17 + 0.44 * shine + 1.24 * pulse) * fade, h.voice[g] * 0.5);
          const left = spot(a, -wide), right = spot(b, -wide);
          const high = spot(a, wide), low = spot(b, wide);
          k.face([left, right, low, high], [inner, p, p, inner]);
          k.face([left, right, spot(b, -wide, -0.068), spot(a, -wide, -0.068)], [p, inner, shadow, shadow]);
          const lip = wide + 0.004 + 0.014 * pulse;
          if (sharp === 2 || i % 2 === 0) k.face([high, low, spot(b, lip), spot(a, lip)], edge);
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
