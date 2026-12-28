/**
 * Tilings of the hyperbolic plane, drawn in Poincaré's disc after Coxeter and Escher: tiles of `sides` sides, four
 * round every corner. The mirrors are circles that cross the rim squarely, and folding a point in them brings it home
 * to the middle tile.
 */
export interface Tiling { sides: number; far: number; radius: number; inner: number }
type Complex = [number, number];
/**
 * Which tile a point came from, as far as it matters: each mirror switches one of four marks. Since mirrors that meet
 * do so squarely, the order of crossing them makes no difference, and a tile always has the same marks.
 */
export type Kind = [number, number, number, number];

export function tiling(sides: number): Tiling {
  const s = Math.sin(Math.PI / sides);
  const far = Math.SQRT1_2 / Math.sqrt(0.5 - s * s);
  const radius = s / Math.sqrt(0.5 - s * s);
  return { sides, far, radius, inner: far - radius };
}

/** The mirror a point lies behind, or -1. */
function mirrorAt(t: Tiling, x: number, y: number): number {
  const k = Math.round(Math.atan2(y, x) / ((2 * Math.PI) / t.sides));
  const a = (k * 2 * Math.PI) / t.sides;
  if (Math.hypot(x - t.far * Math.cos(a), y - t.far * Math.sin(a)) >= t.radius) return -1;
  return (k + t.sides) % t.sides;
}

/** The shader does the same for every pixel. */
export function foldHome(t: Tiling, x: number, y: number, from: Kind = [0, 0, 0, 0]): { x: number; y: number; kind: Kind } {
  const kind: Kind = [...from];
  for (let i = 0; i < 60; i++) {
    const k = mirrorAt(t, x, y);
    if (k < 0) break;
    const [cx, cy] = mirror(t, k);
    const pull = t.radius ** 2 / ((x - cx) ** 2 + (y - cy) ** 2);
    x = cx + (x - cx) * pull;
    y = cy + (y - cy) * pull;
    kind[k % 4] = 1 - kind[k % 4];
  }
  return { x, y, kind };
}

const mirror = (t: Tiling, k: number): Complex => {
  const a = (k * 2 * Math.PI) / t.sides;
  return [t.far * Math.cos(a), t.far * Math.sin(a)];
};
const times = (a: Complex, b: Complex): Complex => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const plus = (a: Complex, b: Complex): Complex => [a[0] + b[0], a[1] + b[1]];
const bar = (a: Complex): Complex => [a[0], -a[1]];

/**
 * Where the viewer is: z becomes (a z + b) / (b̄ z + ā), after a reflection of z in the real line if `mirrored`.
 * Whenever the middle of the view leaves the middle tile it is folded home, so the numbers stay small for ever.
 */
export class View {
  a: Complex = [1, 0];
  b: Complex = [0, 0];
  mirrored = 0;
  kind: Kind = [0, 0, 0, 0];

  constructor(readonly tiling: Tiling) {}

  copy(): View {
    return Object.assign(new View(this.tiling), { a: [...this.a], b: [...this.b], mirrored: this.mirrored, kind: [...this.kind] });
  }

  /** Slides by a small step, as seen on the screen, and turns by `turn` radians. */
  slide(x: number, y: number, turn: number, home = true): void {
    const side = this.mirrored ? -1 : 1;
    const long = 1 / Math.sqrt(1 - x * x - y * y);
    const half: Complex = [Math.cos(turn / 2), side * Math.sin(turn / 2)];
    const a = times([long, 0], half);
    const b = times([x * long, side * y * long], bar(half));
    // The step comes first, then the view as it was.
    [this.a, this.b] = [plus(times(this.a, a), times(this.b, bar(b))), plus(times(this.a, b), times(this.b, bar(a)))];
    if (home) this.goHome();
    const size = Math.sqrt(this.a[0] ** 2 + this.a[1] ** 2 - this.b[0] ** 2 - this.b[1] ** 2);
    this.a = [this.a[0] / size, this.a[1] / size];
    this.b = [this.b[0] / size, this.b[1] / size];
  }

  private goHome(): void {
    for (let i = 0; i < 8; i++) {
      const [x, y] = this.place(0, 0);
      const k = mirrorAt(this.tiling, x, y);
      if (k < 0) return;
      // A mirror takes w to (c w̄ - 1) / (w̄ - c̄). Divided by i times its size, it has the same form as the view.
      const c = mirror(this.tiling, k);
      const r = this.tiling.radius;
      const [p, q]: Complex[] = [[c[1] / r, -c[0] / r], [0, 1 / r]];
      const [a, b] = [bar(this.a), bar(this.b)];
      [this.a, this.b] = [plus(times(p, a), times(q, bar(b))), plus(times(p, b), times(q, bar(a)))];
      this.mirrored = 1 - this.mirrored;
      this.kind[k % 4] = 1 - this.kind[k % 4];
    }
  }

  /** Where a point of the disc on the screen lies in the tiling. */
  place(x: number, y: number): Complex {
    const z: Complex = [x, this.mirrored ? -y : y];
    const top = plus(times(this.a, z), this.b);
    const low = plus(times(bar(this.b), z), bar(this.a));
    const size = low[0] ** 2 + low[1] ** 2;
    const [u, v] = times(top, bar(low));
    return [u / size, v / size];
  }

  see(x: number, y: number): { x: number; y: number; kind: Kind } {
    return foldHome(this.tiling, ...this.place(x, y), this.kind);
  }
}
