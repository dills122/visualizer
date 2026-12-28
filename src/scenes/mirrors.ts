/** One way to fold the picture. Whatever lies in one wedge of it is seen everywhere. */
export interface Mirror {
  name: string;
  /** The picture is made of twice as many wedges, every other one turned over. */
  sides: number;
  /** Beyond this distance from the middle (half the height is 1) the inside is seen again, turned inside out. 0 for never. */
  rim: number;
  /** Outside a circle of this size stand small copies of what is in it. 0 for none. */
  copies: number;
  /** Whether every other square of a board is bent and the rest are not. */
  chess: boolean;
  /** How many petals a sung note has. */
  petals: number;
}

const plain = { rim: 0, copies: 0, chess: false };

export const MIRRORS: Mirror[] = [
  { ...plain, name: 'eightfold', sides: 4, petals: 8 },
  { ...plain, name: 'pond', sides: 6, rim: 0.86, petals: 6 },
  { ...plain, name: 'quarters', sides: 2, petals: 6 },
  { ...plain, name: 'sixfold', sides: 6, petals: 6 },
  { ...plain, name: 'windows', sides: 4, copies: 0.82, petals: 8 },
  { ...plain, name: 'tenfold', sides: 5, petals: 10 },
  { ...plain, name: 'chess', sides: 4, chess: true, petals: 8 },
  { ...plain, name: 'well', sides: 4, rim: 0.62, petals: 8 },
];

/** A weight on a spring: 0 where it rests, 1 where a full pull would hold it. */
export class Spring {
  at = 0;
  private speed = 0;

  /** `stiff` is how many radians a second it swings, and `damped` how soon that ends: 1 is not to swing at all. */
  constructor(private readonly stiff: number, private readonly damped: number) {}

  move(pull: number, dt: number): void {
    // In small steps, since a spring that is moved in large ones gains speed out of nothing.
    let left = Math.min(dt, 0.1);
    while (left > 1e-9) {
      const step = Math.min(left, 1 / 120);
      this.speed += ((pull - this.at) * this.stiff ** 2 - 2 * this.damped * this.stiff * this.speed) * step;
      this.at += this.speed * step;
      left -= step;
    }
  }
}

const shared = (a: number, b: number): number => (b ? shared(b, a % b) : a);

/** How many corners a star with so many skips to draw its next line, so that one line goes through all of them. */
export function starStep(points: number): number {
  for (let step = Math.ceil(points / 2) - 1; step > 1; step--) if (step <= points * 0.42 && shared(points, step) === 1) return step;
  return 1;
}

/** The `n`th corner that the line comes to, on a circle of size 1. */
export function starCorner(n: number, points: number): [x: number, y: number] {
  const a = (Math.PI * 2 * ((n * starStep(points)) % points)) / points;
  return [Math.cos(a), Math.sin(a)];
}
