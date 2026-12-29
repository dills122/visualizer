import { HalfFloatType, LinearFilter, MirroredRepeatWrapping, RenderTarget, type Texture, type WebGPURenderer } from 'three/webgpu';
import { Fn, float, floatBitsToUint, select, texture, vec2, vec4 } from './tsl';
import type { Node } from './tsl';

export function pictureTarget(options: ConstructorParameters<typeof RenderTarget>[2] = {}): RenderTarget {
  return new RenderTarget(2, 2, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, ...options });
}

/**
 * How much of a new frame to let in so that the picture follows within about `seconds`, as a real phosphor
 * screen did. Fine detail racing past then glows steadily where it would flicker.
 */
export const afterglow = (dt: number, seconds: number): number => 1 - Math.exp(-dt / seconds);

/**
 * Reads a pixel that is not a number as black. In a picture drawn from its own last frame, one such pixel would
 * otherwise spread from frame to frame and never go away. Told by its bits, since a graphics driver may take
 * it for granted that there are none.
 */
export const healed = Fn(([pixel]: Node[]) => {
  const p = vec4(pixel).toVar();
  const bits = floatBitsToUint(float(p.x.add(p.y).add(p.z).add(p.w)));
  return select(bits.bitAnd(0x7f800000).equal(0x7f800000), vec4(0), p);
}) as Node;

/** A picture drawn from its own last frame, which is how nearly every visualizer of the time worked. */
export class Feedback {
  private shown: RenderTarget;
  private spare: RenderTarget;
  private readonly source: Node;
  /** The picture as it stands. Sample it both to draw the next frame and to show this one. */
  readonly picture = {
    sample: (at: Node): Node => healed(this.source.sample(at)),
    /** The same at full detail, for loops, vertex shaders and simulations, which cannot tell how close pixels lie. */
    peek: (at: Node): Node => healed(this.source.sample(at).level(0)),
    /** The mean of four places around, `reach` away to either side and up and down: a small blur, or a smear along one of the two. */
    soft: (at: Node, reach: Node): Node => {
      const [x, y] = [vec2(reach).x, vec2(reach).y];
      const four = [[1, 0.4], [-0.4, 1], [-1, -0.4], [0.4, -1]].map(([i, j]) => this.source.sample(vec2(at).add(vec2(x.mul(i), y.mul(j)))) as Node);
      return healed(four.reduce((sum, one) => sum.add(one)).mul(0.25));
    },
  };

  constructor(options: ConstructorParameters<typeof RenderTarget>[2] = {}) {
    const make = () => pictureTarget({ wrapS: MirroredRepeatWrapping, wrapT: MirroredRepeatWrapping, ...options });
    this.shown = make();
    this.spare = make();
    this.source = texture(this.shown.texture);
  }

  get texture(): Texture {
    return this.shown.texture;
  }

  /** Whatever `draw` draws, sampling `picture`, becomes the new picture. */
  advance(renderer: WebGPURenderer, draw: () => void): void {
    this.source.value = this.shown.texture;
    renderer.setRenderTarget(this.spare);
    draw();
    renderer.setRenderTarget(null);
    [this.shown, this.spare] = [this.spare, this.shown];
    this.source.value = this.shown.texture;
  }

  /** Fit the picture to the window. A resize clears both targets and their history. */
  fit(width: number, height: number, rows: number): { width: number; height: number; resized: boolean } {
    const h = Math.max(2, Math.min(rows, height));
    const w = Math.max(2, Math.round((h * width) / height));
    const resized = Math.abs(this.shown.width - w) > 1 || this.shown.height !== h;
    if (resized) {
      this.shown.setSize(w, h);
      this.spare.setSize(w, h);
    }
    return { width: w, height: h, resized };
  }

  dispose(): void {
    this.shown.dispose();
    this.spare.dispose();
  }
}
