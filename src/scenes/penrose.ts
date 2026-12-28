/**
 * Roger Penrose's tiles, found the way Nicolaas de Bruijn did: draw five sets of evenly spaced lines, and every place
 * where two lines cross stands for one rhombus. Shifting a set of lines makes tiles change places.
 */
export const AXES: [number, number][] = Array.from({ length: 5 }, (_, i) => {
  const a = (i * 2 * Math.PI) / 5 + Math.PI / 2;
  return [Math.cos(a), Math.sin(a)];
});
/** Shifts that add up to nothing give true Penrose tilings; others give their many cousins. */
export const EVEN = [0.21, 0.37, -0.13, -0.28, -0.17];

export interface Block {
  /** Which two lines cross here. It stays the same while the block changes places. */
  name: string;
  /** Its two axes, and the corner both start from. */
  r: number;
  s: number;
  x: number;
  y: number;
}
export interface Area { left: number; right: number; near: number; far: number }

export function blocksIn(shift: readonly number[], area: Area): Block[] {
  const blocks: Block[] = [];
  // A block lies about two and a half times as far out as the crossing it stands for, give or take the shifts.
  let [ox, oy] = [0, 0];
  shift.forEach((v, i) => { ox += (v + 0.5) * AXES[i][0]; oy += (v + 0.5) * AXES[i][1]; });
  const room = 1.6;
  const lines = { left: (area.left - ox - room) / 2.5, right: (area.right - ox + room) / 2.5, near: (area.near - oy - room) / 2.5, far: (area.far - oy + room) / 2.5 };
  const range = (i: number): [number, number] => {
    const [ax, ay] = AXES[i];
    const across = [lines.left * ax, lines.right * ax];
    const along = [lines.near * ay, lines.far * ay];
    return [Math.ceil(Math.min(...across) + Math.min(...along) + shift[i]), Math.floor(Math.max(...across) + Math.max(...along) + shift[i])];
  };
  const ranges = AXES.map((_, i) => range(i));
  for (let r = 0; r < 5; r++) {
    for (let s = r + 1; s < 5; s++) {
      const [[ax, ay], [bx, by]] = [AXES[r], AXES[s]];
      const det = ax * by - ay * bx;
      for (let kr = ranges[r][0]; kr <= ranges[r][1]; kr++) {
        for (let ks = ranges[s][0]; ks <= ranges[s][1]; ks++) {
          const [u, v] = [kr - shift[r], ks - shift[s]];
          const px = (u * by - v * ay) / det;
          const py = (ax * v - bx * u) / det;
          if (px < lines.left || px > lines.right || py < lines.near || py > lines.far) continue;
          let [x, y] = [0, 0];
          for (let j = 0; j < 5; j++) {
            const k = j === r ? kr : j === s ? ks : Math.ceil(px * AXES[j][0] + py * AXES[j][1] + shift[j]);
            x += k * AXES[j][0];
            y += k * AXES[j][1];
          }
          blocks.push({ name: `${r}${s},${kr},${ks}`, r, s, x, y });
        }
      }
    }
  }
  return blocks;
}
