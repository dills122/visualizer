import { HalfFloatType, LinearFilter, MirroredRepeatWrapping, RenderTarget, type Texture, type WebGPURenderer } from 'three/webgpu';
import { texture } from './tsl';
import type { Node } from './tsl';

export function pictureTarget(options: ConstructorParameters<typeof RenderTarget>[2] = {}): RenderTarget {
  return new RenderTarget(2, 2, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, ...options });
}

/**
 * How much of a new frame to let in so that the picture follows within about `seconds`, as a real phosphor
 * screen did. Fine detail racing past then glows steadily where it would flicker.
 */
export const afterglow = (dt: number, seconds: number): number => 1 - Math.exp(-dt / seconds);

/** A picture drawn from its own last frame, which is how nearly every visualizer of the time worked. */
export class Feedback {
  private shown: RenderTarget;
  private spare: RenderTarget;
  /** The picture as it stands. Sample it both to draw the next frame and to show this one. */
  readonly picture: Node;

  constructor(options: ConstructorParameters<typeof RenderTarget>[2] = {}) {
    const make = () => pictureTarget({ wrapS: MirroredRepeatWrapping, wrapT: MirroredRepeatWrapping, ...options });
    this.shown = make();
    this.spare = make();
    this.picture = texture(this.shown.texture);
  }

  get texture(): Texture {
    return this.shown.texture;
  }

  /** Whatever `draw` draws, sampling `picture`, becomes the new picture. */
  advance(renderer: WebGPURenderer, draw: () => void): void {
    this.picture.value = this.shown.texture;
    renderer.setRenderTarget(this.spare);
    draw();
    renderer.setRenderTarget(null);
    [this.shown, this.spare] = [this.spare, this.shown];
    this.picture.value = this.shown.texture;
  }

  /** `height` rows, whatever the size of the window. */
  fit(width: number, height: number, rows: number): { width: number; height: number } {
    const h = Math.max(2, Math.min(rows, height));
    const w = Math.max(2, Math.round((h * width) / height));
    if (Math.abs(this.shown.width - w) > 1 || this.shown.height !== h) {
      this.shown.setSize(w, h);
      this.spare.setSize(w, h);
    }
    return { width: w, height: h };
  }

  dispose(): void {
    this.shown.dispose();
    this.spare.dispose();
  }
}
