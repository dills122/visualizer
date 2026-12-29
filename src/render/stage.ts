import { HalfFloatType, NodeMaterial, NoToneMapping, QuadMesh, RenderPipeline, RenderTarget, WebGPURenderer } from 'three/webgpu';
import { Fn, dot, exp, float, length, mix, mx_noise_float, smoothstep, texture, uniform, uv, vec2, vec3, vec4, screenCoordinate } from './tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import type { MusicState } from '../music/tracker';
import type { Scene } from '../scenes/scene';
import { SCENES } from '../scenes';
import { Guard } from './guard';
import { grain } from './noise';
import { rehearse } from './rehearse';
import { Shelf } from './shelf';
import type { Rgb } from './palette';
import type { Node } from './tsl';
import { MusicUniforms } from './uniforms';

export interface StageOptions { forceWebGL: boolean; reducedMotion?: boolean; quality?: 'high' | 'low'; /** Off only to see what the guard does. */ guarded?: boolean; onLost?: (reason: unknown) => void }

/** Scenes kept ready. Each holds several full-size pictures in graphics memory. */
const KEEP = 5;

/** Owns the renderer. Runs the current scene, blends into the next one, and grades the result. */
export class Stage {
  readonly uniforms: MusicUniforms;
  readonly backend: 'webgpu' | 'webgl';
  private readonly quality: 'high' | 'low';
  private readonly scenes = new Shelf<Scene>(KEEP, (name) => this.build(name), (scene) => scene.dispose());
  private current: Scene | null = null;
  private incoming: Scene | null = null;
  /** The scene whose shaders are being built, and whether they are done. */
  private rehearsal: { scene: Scene; over: boolean } | null = null;
  /** A scene that was asked for before it was ready. */
  private awaited: { name: string; seconds: number } | null = null;
  private blendSeconds = 0;
  private readonly blend = uniform(0);
  private readonly wipeSeed = uniform(0);
  private readonly from: Node = texture(emptyTarget().texture);
  private readonly to: Node = texture(emptyTarget().texture);
  private readonly mixed = emptyTarget();
  /** What was on show when another scene was chosen halfway through a blend. Two, as one may be blended into the other. */
  private readonly held = [emptyTarget(), emptyTarget()];
  private readonly mixer: QuadMesh;
  private readonly grade: RenderPipeline;
  private readonly guard: Guard | null;
  private readonly show: RenderPipeline | null = null;
  private readonly glow: ReturnType<typeof bloom>;

  static async create(canvas: HTMLCanvasElement, opts: StageOptions): Promise<Stage> {
    const renderer = new WebGPURenderer({ canvas, antialias: false, forceWebGL: opts.forceWebGL, powerPreference: 'high-performance' });
    const report = renderer.onDeviceLost;
    renderer.onDeviceLost = (info) => {
      report.call(renderer, info); // also stops the renderer from drawing
      opts.onLost?.(new Error(`${info.api} Device Lost: ${info.message}`));
    };
    await renderer.init();
    renderer.frameAutoUpdate = false; // the glow is drawn once a frame, and `render` knows best when one begins
    return new Stage(renderer, opts);
  }

  private constructor(readonly renderer: WebGPURenderer, opts: StageOptions) {
    this.backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl';
    this.quality = opts.quality ?? (this.backend === 'webgpu' ? 'high' : 'low');
    this.uniforms = new MusicUniforms(opts.reducedMotion);
    renderer.toneMapping = NoToneMapping;

    const material = new NodeMaterial();
    material.fragmentNode = this.mixNode();
    this.mixer = new QuadMesh(material);

    const image = texture(this.mixed.texture) as Node;
    this.glow = bloom(image, 0.5, 0.65, 0.55);
    this.grade = new RenderPipeline(renderer);
    this.grade.outputNode = this.gradeNode(image, this.glow as Node);
    this.guard = opts.guarded === false ? null : new Guard();
    if (this.guard) {
      this.grade.outputColorTransform = false; // goes into a picture first, and only then on the screen
      this.show = new RenderPipeline(renderer);
      this.show.outputNode = this.guard.output;
    }
  }

  get sceneName(): string | null {
    return this.awaited?.name ?? (this.incoming ?? this.current)?.name ?? null;
  }

  /** Blends to a scene, or shows it at once if `seconds` is 0. A blend waits until the scene is ready. */
  setScene(name: string, seconds: number): void {
    if (name === this.sceneName) return;
    this.awaited = null;
    if (name === this.sceneName) return;
    if (this.current && seconds > 0 && !this.isReady(name)) {
      this.awaited = { name, seconds };
      return;
    }
    const scene = this.scene(name);
    if (this.rehearsal?.scene === scene) {
      this.rehearsal = null;
      scene.restart?.();
    }
    if (!this.current || seconds <= 0) {
      this.incoming = scene;
      this.finishBlend();
      return;
    }
    if (this.incoming) this.hold(this.current, this.incoming);
    this.incoming = scene;
    this.blendSeconds = seconds;
    this.blend.value = 0;
    this.wipeSeed.value = (this.wipeSeed.value + 7.3) % 97;
  }

  isReady(name: string): boolean {
    return this.scenes.has(name) && this.rehearsal?.scene.name !== name;
  }

  /** Gets a scene ready in the background, unless another is being made ready. */
  prepare(name: string, m: MusicState): void {
    if (this.rehearsal || this.isReady(name)) return;
    const scene = this.scene(name);
    const rehearsal = { scene, over: false };
    this.rehearsal = rehearsal;
    rehearse(this.renderer, (standIn) => scene.update(m, standIn))
      // If it cannot be built, showing it will say so.
      .catch((error: unknown) => console.warn(`Could not prepare ${name}.`, error))
      .finally(() => { rehearsal.over = true; });
  }

  /** Brings on what has become ready since the last frame. */
  private bringOn(m: MusicState): void {
    if (this.rehearsal?.over) {
      const { scene } = this.rehearsal;
      this.rehearsal = null;
      scene.restart?.();
      scene.update(m, this.renderer);
    }
    if (!this.awaited) return;
    const { name, seconds } = this.awaited;
    if (!this.isReady(name)) return this.prepare(name, m);
    this.awaited = null;
    this.setScene(name, seconds);
  }

  set reducedMotion(wanted: boolean) {
    this.uniforms.reducedMotion = wanted;
  }

  setPalette(stops: Rgb[]): void {
    this.uniforms.setPalette(stops);
  }

  /** `width` and `height` are in device pixels; `scale` trades sharpness for speed. */
  resize(width: number, height: number, scale = 1): void {
    const w = Math.max(2, Math.round(width * scale));
    const h = Math.max(2, Math.round(height * scale));
    this.renderer.setSize(w, h, false);
    this.mixed.setSize(w, h);
    this.guard?.resize(w, h);
    this.uniforms.resolution.value.set(w, h);
    this.uniforms.aspect.value = w / h;
    for (const scene of this.scenes.values()) scene.resize(w, h);
  }

  render(m: MusicState): void {
    if (!this.current) return;
    this.renderer.updateFrame(m.dt);
    this.uniforms.update(m);
    this.bringOn(m);
    // Submit the sky before building the other scene's 3D texture on the CPU.
    // Only the draw order changes. The wipe still samples current and incoming in that order.
    const incoming = this.incoming;
    const skyFirst = incoming?.name === 'aurora' && (this.current.name === 'lava' || this.current.name === 'mercury');
    if (skyFirst) incoming.update(m, this.renderer);
    this.current.update(m, this.renderer);
    if (incoming) {
      if (!skyFirst) incoming.update(m, this.renderer);
      this.blend.value = Math.min(1, this.blend.value + m.dt / this.blendSeconds);
    }
    this.from.value = this.current.output;
    this.to.value = (this.incoming ?? this.current).output;
    this.renderer.setRenderTarget(this.mixed);
    this.mixer.render(this.renderer);
    this.renderer.setRenderTarget(null);
    this.glow.strength.value = 0.42 + 0.25 * m.drop;
    if (this.guard) {
      this.renderer.setRenderTarget(this.guard.picture);
      this.grade.render();
      this.guard.watch(this.renderer, m.dt);
      this.show!.render();
    } else {
      this.grade.render();
    }
    if (this.incoming && this.blend.value >= 1) this.finishBlend();
  }

  private finishBlend(): void {
    this.current = this.incoming;
    this.incoming = null;
    this.blend.value = 0;
    for (const target of this.held) target.setSize(2, 2); // no longer on show, and large
  }

  /**
   * Stops a blend where it is, so that the next can begin from there. The two scenes stand still for that second or
   * so, since playing three at once is more than many machines can do.
   */
  private hold(from: Scene, to: Scene): void {
    const target = this.held.find(({ texture }) => texture !== from.output)!;
    target.setSize(this.mixed.width, this.mixed.height);
    this.from.value = from.output;
    this.to.value = to.output;
    this.renderer.setRenderTarget(target);
    this.mixer.render(this.renderer);
    this.renderer.setRenderTarget(null);
    this.current = { name: 'what was on show', output: target.texture, update() {}, resize() {}, dispose() {} };
  }

  private scene(name: string): Scene {
    return this.scenes.get(name, [this.current, this.incoming, this.rehearsal?.scene ?? null].filter((s) => s !== null));
  }

  private build(name: string): Scene {
    const entry = SCENES.find((s) => s.name === name);
    if (!entry) throw new Error(`No scene called ${name}`);
    const scene = entry.make({ uniforms: this.uniforms, quality: this.quality });
    const { x, y } = this.uniforms.resolution.value;
    scene.resize(x, y);
    return scene;
  }

  /** The new scene soaks in through a cloudy edge, brightest parts first. */
  private mixNode(): Node {
    return Fn(() => {
      // One invalid pixel would spread across the whole screen through the bloom.
      const a = this.from.sample(uv()).rgb.clamp(0, 40).toVar();
      const b = this.to.sample(uv()).rgb.clamp(0, 40).toVar();
      const p = uv().mul(vec2(this.uniforms.aspect, 1)).mul(2.2);
      const cloud = mx_noise_float(vec3(p, this.wipeSeed)).add(mx_noise_float(vec3(p.mul(2.7), this.wipeSeed)).mul(0.5));
      const lead = cloud.mul(0.35).add(0.5).add(dot(b, vec3(0.2, 0.5, 0.1)).min(1).mul(0.25)).clamp(0, 1);
      const edge = this.blend.mul(1.5).sub(0.25);
      const k = smoothstep(edge.add(0.25), edge.sub(0.25), lead.oneMinus());
      return vec4(mix(a, b, k), 1);
    })() as Node;
  }

  private gradeNode(image: Node, glow: Node): Node {
    const u = this.uniforms;
    return Fn(() => {
      const p = uv().sub(0.5).toVar();
      const r2 = dot(p, p).toVar();
      // Lens fringing toward the corners, a touch more on kicks.
      const fringe = p.mul(r2).mul(u.kick.mul(0.012).add(0.012)).mul(u.motion);
      const c = vec3(image.sample(uv().sub(fringe)).r, image.sample(uv()).g, image.sample(uv().add(fringe)).b).toVar();
      c.addAssign(glow.rgb);
      c.mulAssign(u.flash.mul(0.45).add(1.15));
      // A soft shoulder per channel, so bright colour burns toward white instead of clipping.
      c.assign(float(1).sub(exp(c.negate())));
      c.mulAssign(smoothstep(0.95, 0.25, length(p)).mul(0.45).add(0.55));
      const noise = grain(screenCoordinate.xy, u.clock.hand(60, 64).floor()).sub(0.5);
      c.addAssign(noise.mul(c.mul(0.05).add(0.002)));
      return vec4(c.max(0), 1);
    })() as Node;
  }
}

function emptyTarget(): RenderTarget {
  return new RenderTarget(2, 2, { type: HalfFloatType, depthBuffer: false });
}
