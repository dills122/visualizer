/** A magnet: where it is and how strong. Above zero its lines leave it, below zero they end in it. */
export type Pole = [x: number, y: number, z: number, charge: number];

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/**
 * Follows lines of force out of every magnet above zero. Writes x, y, z and how clear the line still is, for `points`
 * places along each of `lines` lines. A line that reaches a magnet below zero stops there; one that leaves fades out.
 */
export function fieldLines(poles: readonly Pole[], lines: number, points: number, reach: number, out: Float32Array): void {
  const sources = poles.filter((p) => p[3] > 0);
  const each = lines / Math.max(1, sources.length);
  for (let line = 0; line < lines; line++) {
    const which = Math.min(sources.length - 1, Math.floor(line / each));
    const source = sources[which];
    let at = line * points * 4;
    if (!source) {
      out.fill(0, at, at + points * 4);
      continue;
    }
    // Setting out evenly in all directions.
    const n = line - Math.ceil(which * each);
    const up = 1 - (2 * (n + 0.5)) / Math.ceil(each);
    const round = Math.sqrt(Math.max(0, 1 - up * up));
    let x = source[0] + Math.cos(n * GOLDEN) * round * 0.08;
    let y = source[1] + up * 0.08;
    let z = source[2] + Math.sin(n * GOLDEN) * round * 0.08;
    let clear = 1;
    let ended = false;
    for (let i = 0; i < points; i++, at += 4) {
      out[at] = x;
      out[at + 1] = y;
      out[at + 2] = z;
      out[at + 3] = clear;
      if (ended) continue;
      let fx = 0, fy = 0, fz = 0;
      let nearest = Infinity;
      for (const [px, py, pz, charge] of poles) {
        const dx = x - px, dy = y - py, dz = z - pz;
        const d2 = dx * dx + dy * dy + dz * dz + 1e-6;
        const pull = charge / (d2 * Math.sqrt(d2));
        fx += dx * pull;
        fy += dy * pull;
        fz += dz * pull;
        if (charge < 0) nearest = Math.min(nearest, d2);
      }
      const strength = Math.hypot(fx, fy, fz) || 1;
      const left = Math.sqrt(nearest);
      const step = Math.min(Math.max(0.05, reach / points * 1.6), left);
      x += (fx / strength) * step;
      y += (fy / strength) * step;
      z += (fz / strength) * step;
      ended = left < 0.09;
      clear = Math.min(clear, Math.max(0, 1 - Math.hypot(x, y, z) / reach));
    }
  }
}
