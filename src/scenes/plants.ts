// The patterns that Fern grows: how each whole is made of smaller copies of itself.
export const COPIES = 6;
export const TAU = Math.PI * 2;

/**
 * One smaller copy of the whole: how large, turned how far (clockwise), and where its middle goes.
 * `sway` is how far music turns it, about the point of the whole that is at `holdX`, `holdY`.
 */
export interface Copy { size: number; turn: number; x: number; y: number; sway: number; holdX: number; holdY: number }
export interface Plan { copies: Copy[]; seed: number }
export const ROOT = -0.42;
/** Height of the trunk drawn by the sound. */
export const TRUNK_HEIGHT = 0.27;
/** The level line drawn by the sound: half its length, and how high it lies. */
export const LINE_HALF = 0.31;
export const LINE_HEIGHT = -0.12;

/** Where a copy of this size and turn puts a point of the whole, seen from its own middle. */
const reach = (size: number, turn: number, x: number, y: number) => ({
  x: size * (Math.cos(turn) * x + Math.sin(turn) * y),
  y: size * (Math.cos(turn) * y - Math.sin(turn) * x),
});
/** A copy whose point at `hold` lies at `at`. */
const fixed = (size: number, turn: number, hold: [number, number], at: [number, number], sway: number): Copy => {
  const d = reach(size, turn, ...hold);
  return { size, turn, sway, x: at[0] - d.x, y: at[1] - d.y, holdX: hold[0], holdY: hold[1] };
};
/** The copy turned and resized by the music, without letting go of what it hangs on. */
export const moved = (c: Copy, turn: number, scale: number): Copy => {
  const from = reach(c.size, c.turn, c.holdX, c.holdY);
  const to = reach(c.size * scale, c.turn + turn, c.holdX, c.holdY);
  return { ...c, size: c.size * scale, turn: c.turn + turn, x: c.x + from.x - to.x, y: c.y + from.y - to.y };
};

/** A branch that grows out of the trunk at this height. */
const branch = (size: number, turn: number, height: number, sway: number) => fixed(size, turn, [0, ROOT], [0, height], sway);
const around = (count: number, size: number, radius: number, sway: number, start = 0): Copy[] => Array.from({ length: count }, (_, i) => {
  const a = start + (i / count) * TAU;
  return fixed(size, a, [0, 0], [Math.sin(a) * radius, Math.cos(a) * radius], sway);
});

export const TRUNK = 0;
export const RING = 1;
export const LINE = 2;

export const PLANS: Plan[] = [
  { seed: TRUNK, copies: [branch(0.7, 0.3, -0.16, 0.1), branch(0.6, -0.62, -0.16, -0.1), branch(0.3, 0.9, -0.24, 0.2)] },
  { seed: RING, copies: [...around(6, 0.36, 0.31, 0.5)] },
  { seed: LINE, copies: [
    fixed(0.7071, -TAU / 8, [-LINE_HALF, LINE_HEIGHT], [-LINE_HALF, LINE_HEIGHT], 0.12),
    fixed(0.7071, -TAU * 3 / 8, [-LINE_HALF, LINE_HEIGHT], [LINE_HALF, LINE_HEIGHT], -0.12),
  ] },
  { seed: RING, copies: [fixed(0.86, 0.34, [0, 0], [0, 0], 0.22), ...around(3, 0.3, 0.36, -0.8, 0.4)] },
  { seed: TRUNK, copies: [branch(0.86, 0.035, -0.31, 0.045), branch(0.38, 1.0, -0.29, 0.14), branch(0.38, -0.95, -0.23, -0.14)] },
  { seed: RING, copies: [...around(5, 0.4, 0.29, -0.5), fixed(0.4, Math.PI, [0, 0], [0, 0], 1)] },
  { seed: LINE, copies: [...around(3, 0.5, 0.25, 0.25)] },
];
