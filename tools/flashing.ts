// Measures flashing the way WCAG 2.3.1 describes it: a flash is a rise and a fall of 10% or more in relative
// luminance where the darker side is below 0.8. More than three a second are allowed only if the area flashing
// at the same time stays under a quarter of any 10 degrees of view, about a third of the screen each way.

export const ACROSS = 48;
export const DOWN = 27;
const [WIDE, HIGH] = [16, 9];
/** Changes this close together are seen as one. */
const TOGETHER = 0.1;

/** A time, and the luminance of every cell of the picture, row by row. */
export type LightFrame = [time: number, cells: number[]];

/** The largest share of any part of the view that flashes together more than three times in a second. */
export function flashingArea(film: LightFrame[]): number {
  const cells = Array.from({ length: ACROSS * DOWN }, (_, c) => turns(film, c));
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

/** When one cell finished a rise (+1) or a fall (-1). */
function turns(film: LightFrame[], cell: number): { t: number; way: 1 | -1 }[] {
  const at: { t: number; way: 1 | -1 }[] = [];
  let low = Infinity;
  let high = -Infinity;
  let way = 0;
  for (const [t, cells] of film) {
    const v = cells[cell];
    low = Math.min(low, v);
    high = Math.max(high, v);
    if (way !== -1 && high - v >= 0.1 && v < 0.8) {
      at.push({ t, way: -1 });
      way = -1;
      low = v;
    } else if (way !== 1 && v - low >= 0.1 && low < 0.8) {
      at.push({ t, way: 1 });
      way = 1;
      high = v;
    }
    if (way === 1) low = v;
    if (way === -1) high = v;
  }
  return at;
}

function areaOver(film: LightFrame[], view: { t: number; way: 1 | -1 }[][], atLeast: number): number {
  const share = (t: number, way: 1 | -1) =>
    view.filter((cell) => cell.some((e) => e.way === way && e.t <= t && e.t > t - TOGETHER)).length / view.length;
  const moments = film.map(([t]) => ({ t, up: share(t, 1), down: share(t, -1) }));
  let worst = atLeast;
  for (let area = atLeast + 0.01; area <= 1.0001; area += 0.01) {
    const changes: number[] = [];
    let way = 0;
    for (const { t, up, down } of moments) {
      if (way !== 1 && up >= area - 1e-6 && up >= down) { changes.push(t); way = 1; }
      else if (way !== -1 && down >= area - 1e-6 && down > up) { changes.push(t); way = -1; }
    }
    // Three flashes are six changes.
    if (!changes.some((t, i) => i + 6 < changes.length && changes[i + 6] - t < 1)) break;
    worst = area;
  }
  return Math.min(1, worst);
}
