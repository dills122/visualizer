import { MIDDLE, SPREAD } from '../scenes/singer';
import { exp, float } from './tsl';
import type { Node } from './tsl';
import type { MusicUniforms } from './uniforms';

/** Where a note stands, -1 for deep to 1 for high, as `heightOf` has it for the CPU. */
export const heightAt = (pitch: Node): Node => float(pitch).sub(MIDDLE).mul(SPREAD).clamp(-1, 1);

/** 1 where the tune held its note, and near 0 while it leapt to another, so that a drawn tune lifts the pen between them. */
export const held = (u: MusicUniforms, age: Node): Node => {
  const leap = u.sung(float(age).add(0.05)).y.sub(u.sung(age).y).abs();
  return exp(leap.mul(-45));
};
