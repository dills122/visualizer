/** Something heavy pulled along by a spring, with just enough friction that it does not swing. Moves without corners. */
export class Spring {
  at: number;
  private readonly stiff: number;
  private speed = 0;

  /** The larger `stiff`, the sooner it follows: it is most of the way there after about 3 / stiff seconds. */
  constructor(stiff: number, at = 0) {
    this.stiff = stiff;
    this.at = at;
  }

  /** Worked out exactly, so that it is the same at any frame rate. */
  pull(to: number, dt: number): number {
    const off = this.at - to;
    const push = this.speed + this.stiff * off;
    const left = Math.exp(-this.stiff * dt);
    this.at = to + (off + push * dt) * left;
    this.speed = (this.speed - this.stiff * push * dt) * left;
    return this.at;
  }
}
