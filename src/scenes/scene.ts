import type { Texture, WebGPURenderer } from 'three/webgpu';
import type { MusicState } from '../music/tracker';
import type { MusicUniforms } from '../render/uniforms';

export type SceneExit =
  | { kind: 'ring'; y: number; squash: number }
  | { kind: 'wave' }
  | { kind: 'sunset'; y: number; stripes: number; phase: number }
  | { kind: 'gate'; x: number; y: number; angle: number }
  | { kind: 'curtain'; shore: number }
  | { kind: 'crystal' | 'spiral'; angle: number };

/** Draws into its own texture. The stage decides how it reaches the screen. */
export interface Scene {
  readonly name: string;
  readonly output: Texture;
  /** A gesture to reveal the next scene. Other scenes use the cloud blend. */
  readonly exit?: SceneExit;
  /** During rehearsal include any conditional shaders, even when the music is quiet. Only outgoing scenes get exit progress. */
  update(m: MusicState, renderer: WebGPURenderer, exitProgress?: number, phase?: 'rehearsal'): void;
  /** Forgets that anything was drawn. Needed by scenes that fill something on their first update. */
  restart?(): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

export interface SceneContext { uniforms: MusicUniforms; quality: 'high' | 'low' }
export type SceneFactory = (ctx: SceneContext) => Scene;
