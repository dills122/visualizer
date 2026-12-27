/**
 * Keeps whole-screen flashes to a safe rate. Small ones may use all but one of the
 * slots in any second, so there is always room for a big moment.
 */
export class FlashLimiter {
  private recent: number[] = [];
  constructor(private readonly maxPerSecond = 3) {}

  /** Returns the amount to flash by, or 0 if it is too soon. */
  trigger(amount: number, time: number): number {
    this.recent = this.recent.filter((t) => t <= time && time - t < 1);
    const slots = amount >= 0.5 ? this.maxPerSecond : this.maxPerSecond - 1;
    if (amount <= 0 || this.recent.length >= slots) return 0;
    this.recent.push(time);
    return amount;
  }

  reset(): void {
    this.recent = [];
  }
}
