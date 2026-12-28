/** Knots of the net, across and down. */
export const ACROSS = 28;
export const DOWN = 18;
/** How fast a wave runs through it, in knots a second, how fast it dies, and how strongly every knot is pulled back. */
const RUNS = 16;
const DIES = 1.7;
const BACK = 18;
const STEP = 1 / 90;

/** A net of weights and springs, held at its rim. A hit runs through it as a wave. */
export class Sheet {
  readonly heights = new Float32Array(ACROSS * DOWN);
  private readonly speeds = new Float32Array(ACROSS * DOWN);
  private owed = 0;

  /** Pushes it at a place, -1..1 both ways. */
  hit(x: number, y: number, strength: number): void {
    for (let j = 1; j < DOWN - 1; j++) for (let i = 1; i < ACROSS - 1; i++) {
      const [dx, dy] = [(i / (ACROSS - 1)) * 2 - 1 - x, (j / (DOWN - 1)) * 2 - 1 - y];
      this.speeds[j * ACROSS + i] += strength * 9 * Math.exp(-(dx * dx * 2.4 + dy * dy) * 9);
    }
  }

  /** In steps that are always as long, or it would swing differently on a slow machine. */
  move(dt: number): void {
    for (this.owed += Math.min(dt, 0.1); this.owed >= STEP; this.owed -= STEP) this.step();
  }

  private step(): void {
    const { heights: h, speeds: v } = this;
    const keep = Math.exp(-DIES * STEP);
    for (let j = 1; j < DOWN - 1; j++) for (let i = 1; i < ACROSS - 1; i++) {
      const k = j * ACROSS + i;
      const pull = h[k - 1] + h[k + 1] + h[k - ACROSS] + h[k + ACROSS] - 4 * h[k];
      // A knot that is far out is pulled back harder, so that no beat can throw it out of the picture.
      v[k] = (v[k] + (pull * RUNS ** 2 - BACK * h[k] * (1 + 14 * h[k] * h[k])) * STEP) * keep;
    }
    for (let k = 0; k < h.length; k++) h[k] += v[k] * STEP;
  }
}
