import type { Texture, WebGPURenderer } from 'three/webgpu';
import type { MusicState } from '../music/tracker';
import type { MusicUniforms } from '../render/uniforms';

/** Draws into its own texture. The stage decides how it reaches the screen. */
export interface Scene {
  readonly name: string;
  readonly output: Texture;
  /** The first call may be a rehearsal, with a renderer that draws nothing. */
  update(m: MusicState, renderer: WebGPURenderer): void;
  /** Forgets that anything was drawn. Needed by scenes that fill something on their first update. */
  restart?(): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

export interface SceneContext { uniforms: MusicUniforms; quality: 'high' | 'low' }
export type SceneFactory = (ctx: SceneContext) => Scene;
