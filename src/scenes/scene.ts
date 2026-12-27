import type { Texture, WebGPURenderer } from 'three/webgpu';
import type { MusicState } from '../music/tracker';
import type { MusicUniforms } from '../render/uniforms';

/** Draws into its own texture. The stage decides how it reaches the screen. */
export interface Scene {
  readonly name: string;
  readonly output: Texture;
  update(m: MusicState, renderer: WebGPURenderer): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

export interface SceneContext { uniforms: MusicUniforms; quality: 'high' | 'low' }
export type SceneFactory = (ctx: SceneContext) => Scene;
