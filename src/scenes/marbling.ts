/**
 * Marbled paper as sums, after Aubrey Jaffer and Shufang Lu: every drop of paint and every stroke of a comb is a simple
 * rule for where each point of the bath moves to, and none of them squeezes or stretches the paint's area. Running
 * the rules backwards from a point, newest first, finds the drop whose paint is there.
 */
export type Op = [x: number, y: number, amount: number, kind: number, p: number, q: number, ink: number, seed: number];

export const DROP = 0;
export const COMB = 1;
export const WAVE = 2;
export const SWIRL = 3;
/** Radius of the paint that covers the whole bath to begin with. */
export const FLOOR = 4;
/** The most rules in use at once. */
export const OPS = 88;

let count = 0;
const seed = () => (count = (count + 1) % 1000) * 0.618034 % 1;

/** Paint falling at a place: it makes itself a circle of `radius`. */
export const drop = (x: number, y: number, radius: number, ink: number): Op => [x, y, radius * radius, DROP, 0, 0, ink, seed()];
/** A row of pins, `spacing` apart, pulled along `angle` as far as `pull`. */
export const comb = (angle: number, offset: number, spacing: number, pull: number): Op => [Math.cos(angle), Math.sin(angle), pull, COMB, spacing, offset % spacing, 0, 0];
/** The bath rocked to and fro along `angle`, in waves `length` across for each radian. */
export const wave = (angle: number, pull: number, length: number, offset: number): Op => [Math.cos(angle), Math.sin(angle), pull, WAVE, length, offset % (length * Math.PI * 2), 0, 0];
/** A stick turned round in the paint: `turn` radians in the middle, less further out. */
export const swirl = (x: number, y: number, turn: number, reach: number): Op => [x, y, turn, SWIRL, reach, 0, 0, 0];

/** The place of the `n`th drop, evenly spread and never where the last few were. `spread` is 1 up to the edges. */
export const place = (n: number, aspect: number, spread = 1): [x: number, y: number] => [
  ((((n * 0.7548777) % 1) + 1) % 1 - 0.5) * aspect * spread, ((((n * 0.5698403) % 1) + 1) % 1 - 0.5) * spread,
];

/** How far a comb drags what is `apart` of the way from a pin to the middle between two. */
export const drag = (apart: number): number => Math.exp(-3.2 * Math.sqrt(apart * apart + 0.006));

/** Follows a point back through the rules, newest first. `hit` is the drop it began in, or -1. The shader does the same. */
export function trace(ops: readonly Op[], x: number, y: number): { x: number; y: number; hit: number } {
  for (let i = 0; i < ops.length; i++) {
    const [a, b, amount, kind, p, q] = ops[i];
    if (kind === DROP) {
      const [dx, dy] = [x - a, y - b];
      const d2 = dx * dx + dy * dy;
      if (d2 < amount) return { x, y, hit: i };
      const k = Math.sqrt(1 - amount / Math.max(d2, 1e-9));
      x = a + dx * k;
      y = b + dy * k;
    } else if (kind === SWIRL) {
      const [dx, dy] = [x - a, y - b];
      const turn = -amount * Math.exp(-(dx * dx + dy * dy) / (p * p));
      x = a + dx * Math.cos(turn) - dy * Math.sin(turn);
      y = b + dx * Math.sin(turn) + dy * Math.cos(turn);
    } else {
      const across = y * a - x * b;
      const turns = (across + q) / p;
      const pull = amount * (kind === COMB ? drag(Math.abs(turns - Math.floor(turns) - 0.5) * 2) : Math.sin(turns));
      x -= a * pull;
      y -= b * pull;
    }
  }
  return { x, y, hit: -1 };
}

/** The rules in use, newest first. Under them all lies one drop wider than the sheet, so nowhere is ever bare. */
export class Bath {
  ops: Op[] = [drop(0, 0, FLOOR, 0)];

  constructor(private readonly aspect: number, start: number) {
    // Paint enough to cover everything, thrown evenly.
    for (let i = 0; i < 70; i++) {
      this.ops.unshift(drop(...place(i + start * 31, aspect, 1.15), 0.12 + 0.12 * ((i * 0.618) % 1), i));
      if (i % 12 === 11) this.ops.unshift(comb(i, i * 0.03, 0.16, 0.06));
    }
    this.forget();
  }

  add(op: Op): void {
    this.ops.unshift(op);
    this.forget();
  }

  /** Drops the rules whose paint has been pushed out of sight. */
  forget(): void {
    const floor = this.ops[this.ops.length - 1];
    let last = 0;
    for (let i = 0; i <= 26; i++) {
      for (let j = 0; j <= 16; j++) {
        last = Math.max(last, trace(this.ops, (i / 26 - 0.5) * this.aspect * 1.12, (j / 16 - 0.5) * 1.12).hit);
      }
    }
    if (last < this.ops.length - 1) this.ops.length = last + 1;
    this.ops.length = Math.min(this.ops.length, OPS - 1);
    if (this.ops[this.ops.length - 1] !== floor) this.ops.push(floor);
  }
}
