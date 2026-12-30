/** Seconds that a thing stays, and that it takes to turn into the next: the least and the most of each. */
export interface Span { hold: readonly [number, number]; cross: readonly [number, number] }

/** Numbers from 0 to 1 that look like chance and are the same every time, so that a scene can be drawn again and compared. */
export function chance(seed: number): () => number {
  let state = Math.imul(seed + 1, 0x9e3779b1) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let v = Math.imul(state ^ (state >>> 15), state | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) / 2 ** 32;
  };
}

/**
 * Goes through a list in shuffled order on a clock of its own, crossing over slowly from one thing to the next. The old
 * players ran several of these side by side, one for each part of the picture, which is why they never seemed to repeat.
 */
export class Rota {
  /** What is on its way out, and what is on its way in. */
  from: number;
  to: number;
  private at = 1;
  private left: number;
  private crossing = 1;
  private bag: number[] = [];
  private readonly random: () => number;

  constructor(private readonly count: number, private readonly span: Span, seed: number) {
    this.random = chance(seed);
    this.from = this.to = this.draw();
    this.left = this.within(span.hold);
  }

  /** How much of `to` there is, 0..1, gently at both ends. */
  get share(): number {
    return this.at * this.at * (3 - 2 * this.at);
  }

  /** True when a change begins. A musical cue may hold a due change, never a crossfade already under way. */
  move(dt: number, canStart = true): boolean {
    if (this.at < 1) {
      this.at = Math.min(1, this.at + dt / this.crossing);
      return false;
    }
    this.left = Math.max(0, this.left - dt);
    return canStart && this.left === 0 && this.hurry(this.within(this.span.cross));
  }

  /** Begins a change now, unless one is under way. */
  hurry(seconds: number): boolean {
    if (this.at < 1 || this.count < 2) return false;
    this.from = this.to;
    this.to = this.draw();
    this.at = 0;
    this.crossing = seconds;
    this.left = this.within(this.span.hold);
    return true;
  }

  private within([least, most]: readonly [number, number]): number {
    return least + (most - least) * this.random();
  }

  private draw(): number {
    if (!this.bag.length) {
      this.bag = Array.from({ length: this.count }, (_, i) => i);
      for (let i = this.count - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
      // The end of one round must not be the beginning of the next.
      if (this.count > 1 && this.bag[this.count - 1] === this.to) this.bag.reverse();
    }
    return this.bag.pop()!;
  }
}
