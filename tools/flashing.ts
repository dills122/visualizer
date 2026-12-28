// Measures flashing the way WCAG 2.3.1 describes it: a flash is a rise and a fall of 10% or more in relative
// luminance where the darker side is below 0.8. More than three a second are allowed only if the area flashing
// at the same time stays under a quarter of any 10 degrees of view, about a third of the screen each way.
// The same goes for saturated red coming or going, at any brightness: it takes less of that to set off a seizure.

export const ACROSS = 48;
export const DOWN = 27;
const [WIDE, HIGH] = [16, 9];
/** Changes this close together are seen as one. */
const TOGETHER = 0.1;

/** A time, and the luminance of every cell of the picture, row by row. */
export type LightFrame = [time: number, cells: number[]];
/** A time, and how much red, green and blue light every cell gives, from 0 to 1. */
export type RedFrame = [time: number, cells: [r: number, g: number, b: number][]];

const LIGHT = Float32Array.from({ length: 256 }, (_, code) => (code / 255) ** 2.2);

/**
 * How much red, green and blue light every cell of a picture gives, from its pixels. Shrinking the picture instead would
 * average their codes and not their light, and take fine detail that blurs for a change in brightness.
 */
export function cellLight(pixels: Uint8ClampedArray, width: number, height: number): [r: number, g: number, b: number][] {
  const cells = Array.from({ length: ACROSS * DOWN }, (): [number, number, number] => [0, 0, 0]);
  const count = new Uint32Array(ACROSS * DOWN);
  for (let y = 0, i = 0; y < height; y++) {
    const row = Math.floor((y * DOWN) / height) * ACROSS;
    for (let x = 0; x < width; x++, i += 4) {
      const at = row + Math.floor((x * ACROSS) / width);
      count[at]++;
      for (let c = 0; c < 3; c++) cells[at][c] += LIGHT[pixels[i + c]];
    }
  }
  return cells.map(([r, g, b], at) => [r / count[at], g / count[at], b / count[at]]);
}

interface Turn { t: number; way: 1 | -1 }

/** The largest share of any part of the view that flashes together more than three times in a second. */
export function flashingArea(film: LightFrame[]): number {
  return worstArea(film, Array.from({ length: ACROSS * DOWN }, (_, c) =>
    turns(film.map(([t, cells]) => [t, cells[c]]), 0.1, (from, to) => Math.min(from, to) < 0.8)));
}

/** The same for saturated red alone. */
export function redFlashingArea(film: RedFrame[]): number {
  return worstArea(film, Array.from({ length: ACROSS * DOWN }, (_, c) => {
    const pure = new Map<number, boolean>(); // whether a cell was saturated while it was this red
    const reds = film.map(([t, cells]): [number, number] => {
      const [r, g, b] = cells[c];
      const red = Math.max(0, r - g - b);
      pure.set(red, r >= 0.8 * (r + g + b) && r > 0);
      return [t, red];
    });
    return turns(reds, 20 / 320, (from, to) => pure.get(from)! || pure.get(to)!);
  }));
}

function worstArea(film: [time: number, ...unknown[]][], cells: Turn[][]): number {
  let worst = 0;
  for (let y = 0; y + HIGH <= DOWN; y += 3) {
    for (let x = 0; x + WIDE <= ACROSS; x += 4) {
      const inView = [];
      for (let j = 0; j < HIGH; j++) for (let i = 0; i < WIDE; i++) inView.push(cells[(y + j) * ACROSS + x + i]);
      worst = Math.max(worst, areaOver(film, inView, worst));
    }
  }
  return worst;
}

/** When one cell finished a rise (+1) or a fall (-1) of at least `step`, where such a change `counts`. */
function turns(values: [time: number, value: number][], step: number, counts: (from: number, to: number) => boolean): Turn[] {
  const at: Turn[] = [];
  let low = Infinity;
  let high = -Infinity;
  let way = 0;
  for (const [t, v] of values) {
    low = Math.min(low, v);
    high = Math.max(high, v);
    if (way !== -1 && high - v >= step && counts(high, v)) {
      at.push({ t, way: -1 });
      way = -1;
      low = v;
    } else if (way !== 1 && v - low >= step && counts(low, v)) {
      at.push({ t, way: 1 });
      way = 1;
      high = v;
    }
    if (way === 1) low = v;
    if (way === -1) high = v;
  }
  return at;
}

/**
 * Where things move, some places brighten while others darken. So a change is only undone by what comes after it: each
 * time, enough of the view must have turned the other way since.
 */
function areaOver(film: [time: number, ...unknown[]][], view: Turn[][], atLeast: number): number {
  /** For every frame and cell, when it last went up and down. */
  const last = { up: [] as Float64Array[], down: [] as Float64Array[] };
  for (const [way, name] of [[1, 'up'], [-1, 'down']] as const) {
    const next = view.map(() => 0);
    const at = new Float64Array(view.length).fill(-Infinity);
    for (const [t] of film) {
      view.forEach((cell, c) => { for (; next[c] < cell.length && cell[next[c]].t <= t; next[c]++) if (cell[next[c]].way === way) at[c] = cell[next[c]].t; });
      last[name].push(at.slice());
    }
  }
  const share = (times: Float64Array, after: number) => {
    let n = 0;
    for (const t of times) if (t > after) n++;
    return n / view.length;
  };
  const most = film.map(([t], i) => ({ up: share(last.up[i], t - TOGETHER), down: share(last.down[i], t - TOGETHER) }));
  for (let area = most.reduce((m, { up, down }) => Math.max(m, up, down), 0); area > atLeast + 0.005; area -= 0.01) {
    const enough = area - 1e-6;
    const changes: number[] = [];
    let way = 0;
    for (let i = 0; i < film.length; i++) {
      const [t] = film[i];
      const after = Math.max(t - TOGETHER, changes.at(-1) ?? -Infinity);
      if (way !== 1 && most[i].up >= enough && share(last.up[i], after) >= enough) way = 1;
      else if (way !== -1 && most[i].down >= enough && share(last.down[i], after) >= enough) way = -1;
      else continue;
      changes.push(t);
      // Three flashes are six changes.
      if (changes.length > 6 && t - changes[changes.length - 7] < 1) return Math.min(1, area);
    }
  }
  return atLeast;
}

/** A smaller share of the picture than this may linger without anyone noticing. */
const SEEN = 0.05;

/**
 * What the guard did to a film, from the share of the picture that it held at every moment: in how many of the frames
 * it held anything, how much at worst, and for how many seconds on end it held enough to be seen.
 */
export function holding(film: [time: number, share: number][]): { frames: number; worst: number; longest: number } {
  let [held, worst, longest, from] = [0, 0, 0, null as number | null];
  for (const [i, [t, share]] of film.entries()) {
    if (share > 0) held++;
    worst = Math.max(worst, share);
    from = share >= SEEN ? from ?? t : null;
    if (from !== null) longest = Math.max(longest, (film[i + 1]?.[0] ?? t) - from);
  }
  return { frames: held / film.length, worst, longest };
}
