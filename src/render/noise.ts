import { Fn, cos, dot, float, fract, sin, vec2, vec3 } from './tsl';
import type { Node } from './tsl';

/** How fast each octave of a swirl runs, and the time after which all of them are back where they began. */
export const SWIRL2_RATES = Array.from({ length: 6 }, (_, i) => 0.6 + i * 0.23);
export const SWIRL2_ROUND = 200 * Math.PI;
export const SWIRL3_RATES = Array.from({ length: 4 }, (_, i) => 0.35 + 0.2 * i);
export const SWIRL3_ROUND = 40 * Math.PI;

/**
 * Smooth swirling 2D flow with no sources or sinks, so whatever it carries never bunches up.
 * Each octave is a wave pushing sideways to its own direction, bent by the ones before it.
 */
export const swirl2 = Fn(([point, t]: Node[]) => {
  const p = vec2(point).toVar();
  const v = vec2(0).toVar();
  const waves = [[0.3, 1.7, 0.5], [2.1, 2.3, 0.42], [4.0, 3.4, 0.3], [5.3, 4.9, 0.22], [1.2, 7.1, 0.15], [3.1, 10.3, 0.1]];
  waves.forEach(([angle, frequency, amount], i) => {
    const k = vec2(Math.cos(angle), Math.sin(angle)).mul(frequency);
    const across = vec2(-Math.sin(angle), Math.cos(angle));
    const push = across.mul(cos(dot(k, p).add(float(t).mul(SWIRL2_RATES[i])).add(i * 1.9)).mul(amount));
    v.addAssign(push);
    p.addAssign(push.mul(0.5));
  });
  return v;
}) as Node;

/** The same idea in three dimensions. */
export const swirl3 = Fn(([point, t]: Node[]) => {
  const p = vec3(point).toVar();
  const v = vec3(0).toVar();
  for (let i = 0; i < 4; i++) {
    const f = 1.1 * 1.75 ** i;
    const a = 0.62 ** i;
    const q = p.mul(f).add(vec3(1.7, 4.1, 2.3).mul(i + 1)).add(float(t).mul(SWIRL3_RATES[i]));
    const push = vec3(
      sin(q.z).add(cos(q.y)), sin(q.x).add(cos(q.z)), sin(q.y).add(cos(q.x)),
    ).mul(a * 0.5);
    v.addAssign(push);
    p.assign(vec3(p.y, p.z, p.x).add(push.mul(0.35)));
  }
  return v;
}) as Node;

/** Cheap per-pixel noise for grain and dithering. */
export const grain = Fn(([pixel, seed]: Node[]) =>
  fract(fract(dot(vec2(pixel).add(float(seed).mul(5.588)), vec2(0.06711056, 0.00583715))).mul(52.9829189))) as Node;
