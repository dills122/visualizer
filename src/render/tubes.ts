import { BufferGeometry, DynamicDrawUsage, InterleavedBuffer, InterleavedBufferAttribute } from 'three/webgpu';

type Three = readonly [number, number, number];

/** Numbers for every corner of a shape that are written anew in each frame, all in one buffer, since it is sent as a whole. */
export function packed<Name extends string>(geometry: BufferGeometry, corners: number, sizes: Record<Name, number>, Buffer: typeof InterleavedBuffer = InterleavedBuffer, own?: Float32Array): { numbers: Float32Array; stride: number; send: () => void } {
  const names = Object.keys(sizes) as Name[];
  const stride = names.reduce((sum, name) => sum + sizes[name], 0);
  const numbers = own ?? new Float32Array(corners * stride);
  const buffer = new Buffer(numbers, stride);
  buffer.setUsage(DynamicDrawUsage);
  let from = 0;
  for (const name of names) {
    geometry.setAttribute(name, new InterleavedBufferAttribute(buffer, sizes[name], from));
    from += sizes[name];
  }
  return { numbers, stride, send: () => { buffer.needsUpdate = true; } };
}

/** One end of a piece of tube: where it is, and two directions across it. */
export interface End { at: Three; up: Three; side: Three }

/**
 * Round bars laid anew in every frame. For a shader, `position` is the middle of the bar, `spoke` points from there
 * to its skin, as long as it is thick, and `about` is whatever the scene wants to say about it.
 */
export class Tubes {
  readonly geometry = new BufferGeometry();
  private readonly corners: ReturnType<typeof packed>;
  private readonly round: [number, number][];
  private count = 0;

  constructor(private readonly most: number, private readonly sides: number) {
    this.corners = packed(this.geometry, most * sides * 2, { position: 3, spoke: 3, about: 4 });
    this.round = Array.from({ length: sides }, (_, i) => [Math.cos((i / sides) * Math.PI * 2), Math.sin((i / sides) * Math.PI * 2)]);
    const index: number[] = [];
    for (let n = 0; n < most; n++) {
      for (let i = 0; i < sides; i++) {
        const [a, b] = [n * sides * 2 + i, n * sides * 2 + ((i + 1) % sides)];
        index.push(a, b, a + sides, b, b + sides, a + sides);
      }
    }
    this.geometry.setIndex(index);
  }

  begin(): void {
    this.count = 0;
  }

  /** A straight piece. What does not fit is left out. */
  bar(from: End, to: End, thick: number, about: readonly number[], aboutEnd: readonly number[] = about): void {
    if (this.count >= this.most) return;
    const { numbers, stride } = this.corners;
    let v = this.count++ * this.sides * 2 * stride;
    for (const [{ at, up, side }, says] of [[from, about], [to, aboutEnd]] as const) {
      for (const [c, s] of this.round) {
        for (let i = 0; i < 3; i++) numbers[v++] = at[i];
        for (let i = 0; i < 3; i++) numbers[v++] = (up[i] * c + side[i] * s) * thick;
        for (let i = 0; i < 4; i++) numbers[v++] = says[i];
      }
    }
  }

  end(): void {
    this.geometry.setDrawRange(0, this.count * this.sides * 6);
    this.corners.send();
  }

  dispose(): void {
    this.geometry.dispose();
  }
}
