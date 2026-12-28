const TAU = Math.PI * 2;
/** After this many hills the walk is back where it began. */
export const LAP = 60;
/** How much larger each hill looks than the one behind it. */
const NEARER = 1.55;

/** `x`: where the road crosses the hill. `lean`: how far it moves over by the next, nearer one. */
export interface Hill { x: number; lean: number; size: number; id: number }

const road = (n: number): number => 0.55 * Math.sin((TAU * n * 7) / LAP) + 0.25 * Math.sin((TAU * n * 11) / LAP);

/** The hills in sight after walking past `walked` of them, nearest first, as seen from the road. */
export function hillsAhead(walked: number, count: number): Hill[] {
  const first = Math.floor(walked);
  const here = road(walked + 1.6);
  const x = Array.from({ length: count }, (_, j) => road(first + j) - here);
  return x.map((at, j) => ({
    x: at,
    lean: at - NEARER * x[Math.max(0, j - 1)],
    size: 1.95 * NEARER ** -(j + 1 - (walked - first)),
    id: (first + j) % LAP,
  }));
}
