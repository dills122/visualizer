import { uniform } from './tsl';
import type { Node } from './tsl';

const TAU = Math.PI * 2;

/**
 * Time that shaders can read for days. Graphics cards keep about seven digits, so a plain count of seconds turns
 * coarse within hours, and whatever it moves begins to jerk. Here the count stays on the processor, in full, and
 * shaders get hands of the clock: how far each is through its present round. A round ends where the picture is the
 * same as at its start, so nobody sees it begin again.
 */
export class Clock {
  private seconds = 0;
  private readonly hands = new Map<string, { rate: number; round: number; at: { value: number } }>();

  /** All the time there has been, in full. Not for shaders. */
  get now(): number {
    return this.seconds;
  }

  set now(seconds: number) {
    this.seconds = seconds;
    for (const { rate, round, at } of this.hands.values()) at.value = (seconds * rate) % round;
  }

  /** A hand that moves `rate` a second and starts again at `round`, where the picture must be what it is at 0. */
  hand(rate: number, round: number): Node {
    const key = `${rate} ${round}`;
    let hand = this.hands.get(key);
    if (!hand) this.hands.set(key, hand = { rate, round, at: uniform((this.seconds * rate) % round) });
    return hand.at;
  }

  /** For sines and cosines, and any angle. */
  angle = (rate: number): Node => this.hand(rate, TAU);

  /** For `cycle` and `fract`, which are the same at every whole number. */
  turns = (rate: number): Node => this.hand(rate, 1);
}
