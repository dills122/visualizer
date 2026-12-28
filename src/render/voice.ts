import { MIDDLE, SPREAD } from '../scenes/singer';
import { exp, float, mix, vec3 } from './tsl';
import type { Node } from './tsl';
import type { MusicUniforms } from './uniforms';

/** Where a note stands, -1 for deep to 1 for high, as `heightOf` has it for the CPU. */
export const heightAt = (pitch: Node): Node => float(pitch).sub(MIDDLE).mul(SPREAD).clamp(-1, 1);

/** 1 where the tune held its note, and near 0 while it leapt to another, so that a drawn tune lifts the pen between them. */
export const held = (u: MusicUniforms, age: Node): Node => {
  const leap = u.sung(float(age).add(0.05)).y.sub(u.sung(age).y).abs();
  return exp(leap.mul(-45));
};

/** The colour of the singer in every scene of the Trips group, whatever the palette: gold, from deep at 0 to bright at 1. */
export const gold = (bright: Node): Node => mix(vec3(0.46, 0.17, 0.02), vec3(0.88, 0.52, 0.12), bright);
