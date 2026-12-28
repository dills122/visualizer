import { MIDDLE, SPREAD } from '../scenes/singer';
import { float } from './tsl';
import type { Node } from './tsl';

/** Where a note stands, -1 for deep to 1 for high, as `heightOf` has it for the CPU. */
export const heightAt = (pitch: Node): Node => float(pitch).sub(MIDDLE).mul(SPREAD).clamp(-1, 1);
