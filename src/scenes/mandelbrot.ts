export type Complex = readonly [re: number, im: number];

const times = ([a, b]: Complex, [c, d]: Complex): Complex => [a * c - b * d, a * d + b * c];
const inverse = ([a, b]: Complex): Complex => [a / (a * a + b * b), -b / (a * a + b * b)];

/** The middle of a tiny copy of the whole set, and how many steps its orbit takes to come round. */
export interface Place { x: number; y: number; period: number }

/** Found by search: each lies about eleven powers of ten down, past different scenery. */
export const PLACES: readonly Place[] = [
  { x: -0.7461682421442, y: 0.11268128989090119, period: 43 }, // wheel
  { x: 0.2754878280240325, y: 0.006501868458115194, period: 31 }, // elephant
  { x: -0.10066513513412223, y: 0.9566884106358801, period: 31 }, // triple
  { x: -0.7451185753464213, y: 0.13118639353655134, period: 35 }, // seahorse
  { x: 0.0006541915712786774, y: -0.822531183901294, period: 36 }, // deep
  { x: 0.32543955857747237, y: 0.05101512167143066, period: 52 }, // quad
  { x: -0.08806560013830071, y: 0.6543365638604611, period: 54 }, // spiral
  { x: -1.2506917608662675, y: 0.01998381023706843, period: 83 }, // crown
];

export interface Dive {
  /** Where to fall toward. It has the same place in the tiny copy as in the whole set, so arriving is starting again. */
  target: Complex;
  /** Size of the copy, the whole set being 1. */
  size: number;
  /** How far the copy is turned, in radians. */
  turn: number;
  /** Orbits inside the copy are the whole set's own, this many times closer to zero. */
  closer: number;
  period: number;
}

export function diveTo({ x, y, period }: Place): Dive {
  // How the neighbourhood of the copy is scaled and turned: a known sum over one round of its orbit.
  let slope: Complex = [1, 0];
  let sum: Complex = [1, 0];
  let z: Complex = [0, 0];
  for (let i = 1; i < period; i++) {
    const [a, b] = times(z, z);
    z = [a + x, b + y];
    slope = times([2 * z[0], 2 * z[1]], slope);
    const [p, q] = inverse(slope);
    sum = [sum[0] + p, sum[1] + q];
  }
  const scale = inverse(times(sum, times(slope, slope)));
  return {
    target: times([x, y], inverse([1 - scale[0], -scale[1]])),
    size: Math.hypot(...scale), turn: Math.atan2(scale[1], scale[0]),
    closer: Math.hypot(...slope), period,
  };
}

/**
 * The orbit of one point in full precision, as x, y pairs. Graphics cards count to seven digits, so they work
 * out only how far each pixel strays from this. Returns how many steps were taken before it left for good.
 */
export function orbit([x, y]: Complex, out: Float32Array): number {
  const most = out.length / 2;
  let a = 0;
  let b = 0;
  let n = 0;
  for (; n < most; n++) {
    out[n * 2] = a;
    out[n * 2 + 1] = b;
    if (a * a + b * b > 1e6) return n + 1;
    [a, b] = [a * a - b * b + x, 2 * a * b + y];
  }
  return n;
}
