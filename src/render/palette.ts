/** Linear-light RGB. */
export type Rgb = [number, number, number];
export interface Palette { name: string; stops: Rgb[] }

const linear = (byte: number) => {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16))) as Rgb;
const palette = (name: string, ...hex: string[]): Palette => ({ name, stops: hex.map(rgb) });

/** Each runs from background to highlight. */
export const PALETTES: Palette[] = [
  palette('Ember', '#07030a', '#4d0b2c', '#d4322a', '#ff9d3b', '#fff0c4'),
  palette('Lagoon', '#010810', '#07405a', '#0ba39f', '#7ff0bd', '#f6ffe2'),
  palette('Orchid', '#05020f', '#33127a', '#b02fd0', '#ff74a6', '#ffe6d8'),
  palette('Copper', '#02040d', '#0f2f86', '#3a78f0', '#ffa066', '#fff0dc'),
  palette('Moss', '#030704', '#17421f', '#5f9e22', '#e6e545', '#fffde0'),
  palette('Dusk', '#05050c', '#16405e', '#c4527c', '#ffb896', '#f4fbff'),
  // Louder ones, after dance hall posters and ultraviolet lamps.
  palette('Acid', '#08020f', '#5a12c8', '#ff2a8a', '#ffc21a', '#f4ffd0'),
  palette('Blacklight', '#03010f', '#2b18c9', '#e021c9', '#3dffa2', '#f2ffe6'),
  palette('Fillmore', '#0b0208', '#0d6b63', '#ff4a2b', '#ffc83d', '#fff3d0'),
  palette('Paisley', '#0a0210', '#7a0f7c', '#1fa8a0', '#ffb03a', '#fff1dc'),
];

export const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export function blendPalettes(a: Palette, b: Palette, k: number): Rgb[] {
  return a.stops.map((stop, i) => stop.map((v, c) => (k >= 1 ? b.stops[i][c] : v + (b.stops[i][c] - v) * k)) as Rgb);
}

/** Where a colour lies round the colour wheel, 0..1. */
export function hueOf([r, g, b]: Rgb): number {
  const [high, low] = [Math.max(r, g, b), Math.min(r, g, b)];
  if (high === low) return 0;
  const by = high - low;
  const at = high === r ? (g - b) / by : high === g ? 2 + (b - r) / by : 4 + (r - g) / by;
  return (((at / 6) % 1) + 1) % 1;
}

const pure = (hue: number): Rgb => [0, 4, 2].map((from) => {
  const at = (hue * 6 + from) % 6;
  return Math.min(1, Math.max(0, Math.abs(at - 3) - 1));
}) as Rgb;

export const DYES = 5;

/**
 * Five loud, pure colours for posters and dyes, in order round the colour wheel: three from the palette, and two from the
 * widest gap between them. Strong neighbours of about equal light seem to vibrate, which is what posters of the
 * 1960s were after, so dark hues are lifted and pale ones held back.
 */
export function dyes(stops: Rgb[]): Rgb[] {
  const own = [stops[1], stops[2], stops[3]].map(hueOf).sort((a, b) => a - b);
  const gaps = own.map((h, i) => (i < 2 ? own[i + 1] : own[0] + 1) - h);
  const widest = gaps.indexOf(Math.max(...gaps));
  const added = [1, 2].map((i) => (own[widest] + (gaps[widest] * i) / 3) % 1);
  return [...own, ...added].sort((a, b) => a - b).map((hue) => {
    // Pure red flashes more dangerously than any other colour, so near red the rest is never quite missing.
    const red = Math.max(0, 1 - 6 * Math.min(hue, 1 - hue));
    const least = 0.015 + 0.15 * red;
    const c = pure(hue).map((v) => least + (1 - least) * v) as Rgb;
    const k = (0.22 / luminance(c)) ** 0.25;
    return c.map((v) => v * k) as Rgb;
  });
}

/**
 * A colour for whoever sings that nothing else in the picture has: as far round the colour wheel as can be from the two
 * colours that light it. Dark hues are lifted, so that it stands out as clearly in every palette.
 */
export function singerOf(stops: Rgb[]): Rgb {
  const [a, b] = [hueOf(stops[2]), hueOf(stops[3])].sort((x, y) => x - y);
  const hue = b - a > 0.5 ? (a + b) / 2 : ((a + b) / 2 + 0.5) % 1;
  const c = pure(hue).map((v) => 0.12 + 0.88 * v) as Rgb;
  const pale = Math.max(0, (0.5 - luminance(c)) / (1 - luminance(c))) * 0.6;
  return c.map((v) => v + (1 - v) * pale) as Rgb;
}
