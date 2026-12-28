import { Fn, abs, cos, dot, exp, float, fract, sin, vec2, vec3 } from './tsl';
import type { Node } from './tsl';
import type { MusicUniforms } from './uniforms';

/** Turns the hue by `angle` radians and leaves the brightness alone. */
export const turnHue = Fn(([colour, angle]: Node[]) => {
  const c = vec3(colour);
  const axis = float(Math.sqrt(1 / 3));
  const k = cos(angle);
  const across = vec3(c.z.sub(c.y), c.x.sub(c.z), c.y.sub(c.x)).mul(axis);
  return c.mul(k).add(across.mul(sin(angle))).add(dot(c, vec3(1 / 3)).mul(k.oneMinus())).max(0);
}) as Node;

/** The bright part of the palette as an endless loop: `x` and `x + 1` are the same colour. */
export const cycle = (u: MusicUniforms, x: Node): Node => u.palette(abs(fract(float(x)).mul(2).sub(1)).mul(0.68).add(0.28));

/** The kick as a push from the middle: whatever is drawn at `p`, with the middle of the picture at 0, bulges for a moment. */
export const kicked = (u: MusicUniforms, p: Node, strength: number): Node =>
  vec2(p).mul(float(1).sub(u.kick.mul(u.motion).mul(strength).mul(exp(dot(p, p).mul(-7)))));
