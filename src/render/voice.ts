import { MIDDLE, SPREAD } from '../scenes/singer';
import { float, mix, smoothstep, vec3 } from './tsl';
import type { Node } from './tsl';
import type { MusicUniforms } from './uniforms';

/** Where a note stands, -1 for deep to 1 for high, as `heightOf` has it for the CPU. */
export const heightAt = (pitch: Node): Node => float(pitch).sub(MIDDLE).mul(SPREAD).clamp(-1, 1);

/** Seconds of the same note that must lie on either side of a point for a drawn tune to show it. */
const ROOM = 0.09;

/**
 * 1 in the middle of a note that lasts, falling to 0 toward its ends. A tune drawn with this lifts the pen between notes,
 * and a note too short to make a curve leaves nothing, where it would be a stiff little block.
 */
export const held = (u: MusicUniforms, age: Node): Node => {
  const [here, later, before] = [u.sung(age), u.sung(float(age).sub(ROOM).max(0)), u.sung(float(age).add(ROOM))];
  const sings = (at: Node): Node => smoothstep(0.1, 0.45, at.x);
  const leap = later.y.sub(here.y).abs().max(before.y.sub(here.y).abs());
  return sings(later).min(sings(before)).mul(smoothstep(0.08, 0.025, leap));
};

/** The colour of the singer in every scene of the Trips group, whatever the palette: gold, from deep at 0 to bright at 1. */
export const gold = (bright: Node): Node => mix(vec3(0.46, 0.17, 0.02), vec3(0.88, 0.52, 0.12), bright);
