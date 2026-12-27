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
];

export const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export function blendPalettes(a: Palette, b: Palette, k: number): Rgb[] {
  return a.stops.map((stop, i) => stop.map((v, c) => (k >= 1 ? b.stops[i][c] : v + (b.stops[i][c] - v) * k)) as Rgb);
}
