/**
 * The four kinds of pattern Heinrich Klüver found that people see when the eye has nothing to do with it: tunnels,
 * spirals, honeycombs and cobwebs. On the visual cortex all of them are plain stripes and lattices, as Paul Bressloff,
 * Jack Cowan and others showed. The map from cortex to eye, a logarithm, bends them into shape.
 */
export interface Form {
  name: string;
  /** How much of each wave: rays, rings, and the two slanting ones. */
  mix: [rays: number, rings: number, left: number, right: number];
}

export const FORMS: Form[] = [
  { name: 'honeycomb', mix: [0, 1, 1, 1] },
  { name: 'spiral', mix: [0, 0.25, 1, 0.1] },
  { name: 'cobweb', mix: [1, 0.8, 0, 0] },
  { name: 'tunnel', mix: [0.35, 1, 0.15, 0.15] },
  { name: 'lattice', mix: [0, 0, 1, 1] },
  { name: 'funnel', mix: [1, 0.15, 0.5, 0] },
];

/** The four waves on the cortex: how fast each goes outward (along the logarithm of the distance) and round. */
export function waves(n: number): [out: number, around: number][] {
  const long = (2 * n) / Math.sqrt(3); // makes the slanting two and the rings a perfect honeycomb
  return [[0, 2 * n], [long, 0], [long / 2, n], [long / 2, -n]];
}
