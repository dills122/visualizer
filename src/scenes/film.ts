import type { Rgb } from '../render/palette';

/** One lobe of the curves below: a bell with a different width on either side. */
const lobe = (x: number, middle: number, left: number, right: number): number =>
  Math.exp(-0.5 * ((x - middle) * (x < middle ? left : right)) ** 2);

/**
 * The colour a soap film gives back in white light. Light from its front and back faces meets again, and each
 * wavelength is dimmed or doubled by how much further the second had to go: `path`, in nanometres. The first is
 * turned half a wave as it bounces, so a film with no thickness is black. The eye's curves are the fits by
 * Wyman, Sloan and Shirley.
 */
export function filmColour(path: number): Rgb {
  const sum = [0, 0, 0];
  const white = [0, 0, 0];
  for (let wave = 380; wave <= 780; wave += 5) {
    const back = Math.sin((Math.PI * path) / wave) ** 2;
    const eye = [
      1.056 * lobe(wave, 599.8, 0.0264, 0.0323) + 0.362 * lobe(wave, 442, 0.0624, 0.0374) - 0.065 * lobe(wave, 501.1, 0.049, 0.0382),
      0.821 * lobe(wave, 568.8, 0.0213, 0.0247) + 0.286 * lobe(wave, 530.9, 0.0613, 0.0322),
      1.217 * lobe(wave, 437, 0.0845, 0.0278) + 0.681 * lobe(wave, 459, 0.0385, 0.0725),
    ];
    eye.forEach((v, i) => { sum[i] += v * back; white[i] += v; });
  }
  // Under the light that screens call white.
  const [x, y, z] = [(sum[0] / white[0]) * 0.9505, sum[1] / white[1], (sum[2] / white[2]) * 1.089];
  return [
    3.2406 * x - 1.5372 * y - 0.4986 * z,
    -0.9689 * x + 1.8758 * y + 0.0415 * z,
    0.0557 * x - 0.204 * y + 1.057 * z,
  ].map((v) => Math.max(0, v)) as Rgb;
}

/** As many as the picture draws. The first is the large one. */
export const MOST = 18;
/** Seconds a burst takes to cross the bubble. Far slower than the real thing, so that it can be seen. */
const BURST = 0.7;
const GROW = 2.2;

export interface Bubble {
  /** The view is 1 high, with its middle at 0 and up above zero. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  full: number;
  /** 0 whole, 1 gone. */
  burst: number;
  /** How far it is squeezed out of round, and how fast that is changing. */
  wobble: number;
  swing: number;
  turn: number;
}

export interface Breath {
  drop: number; kick: number; level: number; near: boolean;
  /** How strongly somebody sings and how high, 0..1, and whether a new note has just begun. */
  snare?: number; lead?: number; pitch?: number; sung?: boolean;
}

/** Where the bubbles are: one large, one that is the singer, the others small, and what kicks, drops and notes do to them. */
export class Bubbles {
  readonly all: Bubble[] = Array.from({ length: MOST }, (_, i) => ({
    x: 0, y: 0, vx: 0, vy: 0, size: i === 0 ? 0.4 : 0, full: i === 0 ? 0.4 : 0, burst: 0, wobble: 0, swing: 0, turn: i * 2.4,
  }));
  private time = 0;
  private lastDrop = 0;
  private lastKick = 0;
  private lastSnare = 0;
  private seed = 1;
  private wait = 0;
  private blown = 0;

  constructor() {
    for (let i = 2; i < 8; i++) this.blow(this.all[i], (this.chance() - 0.5) * 1.6, (this.chance() - 0.5) * 0.9);
    for (let i = 2; i < 8; i++) this.all[i].size = this.all[i].full;
  }

  step(dt: number, aspect: number, { drop, kick, level, near, snare = 0, lead = 0, pitch = 0.4, sung = false }: Breath): void {
    this.time = (this.time + dt) % (Math.PI * 200);
    const [large, singer, ...small] = this.all;
    const dropped = drop > this.lastDrop + 0.3;
    const kicked = kick > this.lastKick + 0.25;
    this.lastDrop = drop;
    this.lastKick = kick;
    const snapped = snare > this.lastSnare + 0.25;
    this.lastSnare = snare;
    if (dropped && large.burst === 0) {
      large.burst = 1e-3;
      // What was one large bubble is now many small ones, set free from where it was.
      small.forEach((b, i) => {
        const a = i * 2.39996;
        const r = large.size * Math.sqrt((i + 0.5) / small.length) * 0.9;
        this.blow(b, large.x + Math.cos(a) * r, large.y + Math.sin(a) * r);
        b.vx = Math.cos(a) * (0.25 + 0.5 * this.chance());
        b.vy = Math.sin(a) * (0.25 + 0.5 * this.chance());
      });
    }
    if (large.burst > 0) {
      large.burst += dt / BURST;
      if (large.burst >= 1) Object.assign(large, { burst: 0, size: 0, full: 0.4, wobble: 0.03, swing: 0 });
    } else {
      const wanted = near ? 0.92 : 0.4;
      large.full += (wanted - large.full) * (1 - Math.exp(-dt / 1.8));
      large.size += (large.full - large.size) * (1 - Math.exp((-dt * 3) / GROW));
    }
    const hang = near ? 0.3 : 1;
    large.x = 0.16 * aspect * hang * Math.sin(this.time * 0.13);
    large.y = 0.035 * Math.sin(this.time * 0.31);

    // The singer's bubble rides on the tune beside the large one, and is only there while somebody sings.
    const quick = 1 - Math.exp(-dt / 0.08);
    const there = lead > 0.06;
    singer.full = there ? 0.055 + 0.085 * Math.min(1, lead * 1.3) : 0;
    singer.size += (singer.full - singer.size) * quick;
    singer.x = aspect * (0.3 * Math.cos(this.time * 0.21) + 0.02);
    if (there) singer.y += ((pitch - 0.46) * 0.78 - singer.y) * quick;
    if (sung) {
      singer.swing += 1.5;
      // Each note blows a small one off it.
      const next = small[this.blown++ % 7];
      this.blow(next, singer.x, singer.y);
      const a = this.blown * 2.39996;
      Object.assign(next, { vx: Math.cos(a) * 0.55, vy: Math.sin(a) * 0.35 + 0.1, full: 0.022 + 0.02 * this.chance() });
    }

    this.wait -= dt;
    small.forEach((b, i) => {
      if (b.full === 0) {
        if (this.wait > 0) return;
        this.wait = 1.6 - level;
        this.blow(b, (this.chance() - 0.5) * aspect, -0.62);
        return;
      }
      b.size += (b.full - b.size) * (1 - Math.exp(-dt / 0.25));
      // Large ones rise faster; all of them drift on the same slow air.
      const [wx, wy] = [0.05 * Math.sin(this.time * 0.4 + b.y * 3 + i), 0.035 + b.full * 0.35 + 0.05 * level];
      const drag = 1 - Math.exp(-dt / 0.6);
      b.vx += (wx - b.vx) * drag;
      b.vy += (wy - b.vy) * drag;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.y > 0.6 + b.full || Math.abs(b.x) > aspect * 0.5 + 0.3) b.full = b.size = 0;
    });

    for (const b of this.all) {
      if (kicked) b.swing += kick * 0.75 * (b === large ? 1 : 0.6);
      // A snare snaps at the small ones only, by turns to the left and right.
      if (snapped && b !== large && b !== singer) {
        b.swing += 2.4 * snare;
        b.vx += snare * 0.5 * (small.indexOf(b) % 2 ? 1 : -1);
      }
      // A soap bubble rings like a bell made of jelly, small ones quicker.
      const stiff = b === large ? 130 : 260;
      b.swing += (-stiff * b.wobble - 2.6 * b.swing) * dt;
      b.wobble = Math.min(0.14, Math.max(-0.14, b.wobble + b.swing * dt));
      b.turn = (b.turn + dt * (b === large ? 0.05 : 0.2)) % (Math.PI * 2);
    }
  }

  private blow(b: Bubble, x: number, y: number): void {
    Object.assign(b, { x, y, vx: 0, vy: 0.05, size: 0, full: 0.025 + 0.085 * this.chance() ** 2, burst: 0 });
  }

  private chance(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }
}
