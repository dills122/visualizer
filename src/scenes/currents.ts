import { abs, atan, cos, exp, float, floor, fract, length, max, mod, sin, smoothstep, square, vec2 } from '../render/tsl';
import type { Node } from '../render/tsl';

/** What a flow is told of a place: where it is (up above zero, the picture 2 high), how far from the middle, and at what angle. */
export interface Place { p: Node; r: Node; a: Node }

export interface Current {
  name: string;
  /** How far away the last frame is read, per thirtieth of a second: outward to draw things in, inward to push them out. */
  from: (at: Place) => Node;
  /** How coarse its sand is. It lies still while the flow lasts, and combs whatever passes over it. */
  sand: number;
  /** How far light spreads sideways and up and down, in thousandths of the height. */
  blur: [across: number, up: number];
  /** Seconds in which light dies away to a third. */
  lasts: number;
  /** Whether the edge is where things come from. Otherwise the middle has to keep it supplied. */
  inward: boolean;
}

/** Further from the middle by `out`, and round it by `turn` radians. */
const polar = ({ p, r }: Place, out: Node | number, turn: Node | number): Node =>
  vec2(p).div(max(r, 0.02)).mul(out).add(vec2(p.y.negate(), p.x).mul(turn));

/** The flows of the old players, one after another: each a map that is worked out once and then stands still. */
export const CURRENTS: Current[] = [
  { name: 'creep', sand: 0.006, blur: [1.2, 1.2], lasts: 3.2, inward: false,
    from: (at) => polar(at, at.r.mul(-0.011), 0.011) },
  { name: 'whirlpool', sand: 0.004, blur: [1.2, 1.2], lasts: 3.4, inward: true,
    from: (at) => polar(at, at.r.mul(0.013).add(0.003), exp(at.r.mul(-2.4)).mul(0.13)) },
  { name: 'lenses', sand: 0.002, blur: [1, 1], lasts: 2.6, inward: false,
    from: (at) => {
      const g = 0.42;
      const m = mod(at.r, g);
      return polar(at, m.mul(m).div(g).sub(m).mul(0.16).sub(0.002), mod(floor(at.r.div(g)), 2).mul(2).sub(1).mul(0.009));
    } },
  { name: 'star', sand: 0.012, blur: [1, 1], lasts: 2.2, inward: false,
    from: (at) => {
      const ray = sin(at.a.mul(7));
      return polar(at, ray.mul(ray).mul(ray).mul(at.r).mul(-0.034).sub(at.r.mul(0.012)), 0.002);
    } },
  { name: 'spirals', sand: 0.007, blur: [1, 1], lasts: 3.6, inward: true,
    from: (at) => polar(at, float(0.014), sin(at.r.mul(5.5).sub(at.a.mul(2))).mul(0.014).add(0.009)) },
  { name: 'tunnel', sand: 0.016, blur: [1, 1], lasts: 2.4, inward: false,
    from: (at) => polar(at, at.r.mul(at.r).mul(at.r).mul(-0.028).sub(at.r.mul(0.01)), -0.004) },
  { name: 'panes', sand: 0.001, blur: [1, 1], lasts: 2.2, inward: false,
    from: ({ p }) => {
      const q = fract(p.div(0.5).add(0.5)).sub(0.5);
      const inside = smoothstep(0.5, 0.36, max(abs(q.x), abs(q.y)));
      return q.mul(-0.05).mul(inside).add(p.mul(0.003));
    } },
  { name: 'ball', sand: 0.002, blur: [1.1, 1.1], lasts: 3, inward: false,
    from: (at) => {
      const inside = at.r.div(0.8);
      const on = smoothstep(1, 0.96, inside);
      return polar(at, at.r.mul(square(inside).oneMinus()).mul(-0.055).mul(on), on.mul(0.012));
    } },
  { name: 'curtain', sand: 0.007, blur: [0.6, 3.4], lasts: 2.6, inward: true,
    from: ({ p }) => vec2(p.x.mul(-0.002), exp(square(p.x).mul(-1.5)).mul(0.034).add(0.008)) },
  { name: 'shear', sand: 0.003, blur: [2, 0.8], lasts: 2.8, inward: true,
    from: ({ p }) => vec2(sin(p.y.mul(6.5)).mul(0.022), sin(p.x.mul(2)).mul(0.003)) },
  { name: 'parting', sand: 0.006, blur: [1, 1], lasts: 2.4, inward: false,
    from: (at) => {
      const off = at.r.sub(0.62);
      return polar(at, off.div(abs(off).add(0.18)).mul(-0.017), 0.005);
    } },
  { name: 'coils', sand: 0.003, blur: [1, 1], lasts: 2.8, inward: false,
    from: (at) => polar(at, at.r.mul(-0.009), cos(float(4.2).div(at.r.add(0.16))).mul(0.021)) },
  { name: 'flames', sand: 0.013, blur: [0.8, 3], lasts: 1.7, inward: false,
    from: ({ p }) => vec2(sin(p.y.mul(4).add(p.x.mul(3))).mul(0.005).add(p.x.mul(0.006)), float(-0.021)) },
  { name: 'drain', sand: 0.003, blur: [1, 1], lasts: 3.8, inward: true,
    from: (at) => polar(at, float(0.008).div(at.r.add(0.5)).add(0.004), float(0.016).div(at.r.add(0.22))) },
];

export const placeAt = (p: Node): Place => ({ p, r: length(p).toVar(), a: atan(p.y, p.x).toVar() });
