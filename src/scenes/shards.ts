type Point = [x: number, y: number];

export interface Shard { corners: [Point, Point, Point]; middle: Point; luck: number }

const chance = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Cuts a square from -1 to 1 into uneven triangles, smaller toward the middle, that fit together exactly. */
export function shards(across: number): Shard[] {
  const corner = (i: number, j: number): Point => {
    const inner = i > 0 && j > 0 && i < across && j < across;
    const shift = (n: number) => (inner ? (chance(i * 57 + j * 131 + n) - 0.5) * 0.72 : 0);
    const place = (k: number, off: number) => {
      const x = ((k + off) / across) * 2 - 1;
      return x * (0.55 + 0.45 * Math.abs(x));
    };
    return [place(i, shift(1)), place(j, shift(2))];
  };
  const out: Shard[] = [];
  const add = (...corners: [Point, Point, Point]) => {
    const middle: Point = [0, 1].map((k) => (corners[0][k] + corners[1][k] + corners[2][k]) / 3) as Point;
    out.push({ corners, middle, luck: chance(out.length * 3.7 + 9) });
  };
  for (let j = 0; j < across; j++) {
    for (let i = 0; i < across; i++) {
      const [a, b, c, d] = [corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)];
      if (chance(i * 7 + j * 13) > 0.5) {
        add(a, b, c);
        add(a, c, d);
      } else {
        add(a, b, d);
        add(b, c, d);
      }
    }
  }
  return out;
}

export interface Weather { level: number; intensity: number; drop: number; phrase: number }

/** When a crystal grows, how fast, and when it breaks and makes way for the next. */
export class Growth {
  /** Steps of growth taken by the crystal there is now. */
  grown = 0;
  private readonly most: number;
  private owed = 0;
  private waited = 0;
  private lastDrop = 0;
  private lastPhrase: number | null = null;

  /** `most` is how many steps take a crystal to the edge of its grid. */
  constructor(most: number) {
    this.most = most;
  }

  step(dt: number, { level, intensity, drop, phrase }: Weather): { steps: number; broke: boolean; thawed: boolean } {
    const full = this.grown >= this.most;
    const dropped = drop > this.lastDrop + 0.3 && this.grown > 40;
    const turned = this.lastPhrase !== null && phrase !== this.lastPhrase;
    this.lastDrop = drop;
    this.lastPhrase = phrase;
    this.waited = full ? this.waited + dt : 0;
    // Time alone can make room for another crystal, but only the music should throw shards.
    const broke = dropped || (full && turned && level > 0.04);
    if (broke || this.waited > 24) {
      this.grown = 0;
      this.owed = 0;
      return { steps: 0, broke, thawed: !broke };
    }
    // Quick at first, so that there is soon something to see.
    const hurry = 1 + 2.5 * Math.max(0, 1 - this.grown / (this.most * 0.3));
    this.owed = Math.min(this.owed + dt * (22 + 22 * level + 22 * intensity) * hurry, 8);
    const steps = Math.min(Math.floor(this.owed), this.most - this.grown);
    this.owed -= Math.floor(this.owed);
    this.grown += steps;
    return { steps, broke: false, thawed: false };
  }
}
