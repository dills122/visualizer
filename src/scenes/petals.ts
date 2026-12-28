/** One ring of petals in a mandala. Lengths are in rings, so every ring can be drawn at any size. */
export interface Ring {
  petals: number;
  /** Which of the five dyes it is painted with. */
  dye: number;
  /** How far up the petal it is widest, 0..1, and how sharp its tip is. */
  widest: number;
  point: number;
  /** How deeply the edge is scalloped, and how far the petal leans, like a paisley. */
  lobes: number;
  curl: number;
  /** How fast it turns, and which way. */
  spin: number;
  /** Bands of colour from the edge to the middle. */
  bands: number;
}

type Recipe = Pick<Ring, 'petals' | 'widest' | 'point' | 'lobes' | 'curl' | 'bands'>;
const petal = (petals: number, widest: number, point: number, lobes: number, curl: number, bands: number): Recipe =>
  ({ petals, widest, point, lobes, curl, bands });

/** Each mandala repeats a few kinds of petal in turn. */
const MANDALAS: Recipe[][] = [
  // lotus
  [petal(16, 0.42, 1.1, 0, 0, 4), petal(16, 0.42, 1.1, 0, 0, 3), petal(32, 0.6, 0.6, 0, 0, 2)],
  // peacock
  [petal(16, 0.7, 0.5, 0, 0, 5), petal(24, 0.72, 0.5, 0, 0, 5)],
  // paisley
  [petal(12, 0.55, 0.8, 0, 0.45, 5), petal(24, 0.5, 0.7, 0, 0, 2), petal(12, 0.55, 0.8, 0, -0.45, 5)],
  // scalloped leaves
  [petal(12, 0.4, 0.9, 0.28, 0, 4), petal(24, 0.65, 0.5, 0, 0, 2), petal(16, 0.45, 0.9, 0.2, 0, 3)],
  // flames
  [petal(16, 0.3, 1.5, 0.08, 0.35, 4), petal(16, 0.3, 1.5, 0.08, 0.35, 3), petal(32, 0.4, 1.2, 0, 0.2, 2)],
  // sunflower
  [petal(24, 0.5, 1.3, 0, 0, 3), petal(24, 0.5, 1.3, 0, 0, 3), petal(20, 0.7, 0.5, 0.15, 0, 5)],
];
export const RECIPES = MANDALAS.length;

export function ringOf(n: number, recipe: number): Ring {
  const kinds = MANDALAS[recipe % RECIPES];
  const kind = kinds[n % kinds.length];
  return { ...kind, dye: (n * 2 + recipe) % 5, spin: (n % 2 ? 1 : -1) * (0.35 + 0.65 * ((n * 0.618) % 1)) };
}
