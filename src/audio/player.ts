import { heardTime } from '../music/tracker';
import workletUrl from './analyzer.worklet.ts?worker&url';
import type { FeatureFrame } from './types';

interface Graph { ctx: AudioContext; input: GainNode; output: GainNode; analyzer: AudioWorkletNode }

/**
 * Plays a file and analyses whatever reaches its input.
 * Events: `state` (play, pause, position), `ended`, `error`.
 */
export class Player extends EventTarget {
  onFrames: (frames: FeatureFrame[]) => void = () => {};
  /** The music jumped: forget what came before. */
  onReset: () => void = () => {};

  private readonly media = new Audio();
  private graph: Promise<Graph> | null = null;
  private live: Graph | null = null;
  private level = 1;

  constructor() {
    super();
    const m = this.media;
    m.preload = 'auto';
    for (const name of ['play', 'pause', 'timeupdate', 'durationchange', 'seeked']) {
      m.addEventListener(name, () => this.dispatchEvent(new Event('state')));
    }
    m.addEventListener('seeked', () => this.jumped());
    m.addEventListener('ended', () => this.dispatchEvent(new Event('ended')));
    m.addEventListener('error', () => {
      if (m.getAttribute('src')) this.dispatchEvent(new Event('error'));
    });
  }

  load(url: string): void {
    this.media.src = url;
    this.jumped();
  }

  /** Must first be called from a click or key press, or the browser will not allow sound. */
  async play(): Promise<void> {
    const { ctx } = await this.start();
    await ctx.resume();
    await this.media.play();
  }

  pause(): void {
    this.media.pause();
  }

  seek(seconds: number): void {
    if (!Number.isFinite(this.media.duration)) return;
    this.media.currentTime = Math.min(this.media.duration, Math.max(0, seconds));
  }

  get playing(): boolean { return !this.media.paused; }
  get position(): number { return this.media.currentTime; }
  get duration(): number { return Number.isFinite(this.media.duration) ? this.media.duration : 0; }

  get volume(): number { return this.level; }
  set volume(value: number) {
    this.level = Math.min(1, Math.max(0, value));
    if (this.live) this.live.output.gain.setTargetAtTime(this.level ** 2, this.live.ctx.currentTime, 0.02);
    this.dispatchEvent(new Event('state'));
  }

  /** The time, on the same clock as the feature frames, now reaching the listener's ears. */
  get heardTime(): number {
    return this.live ? heardTime(this.live.ctx) : 0;
  }

  /** Listen to another source, such as a shared browser tab, instead of a file. */
  async connect(create: (ctx: AudioContext) => AudioNode): Promise<void> {
    const { ctx, input } = await this.start();
    create(ctx).connect(input);
    this.jumped();
  }

  private jumped(): void {
    this.live?.analyzer.port.postMessage('reset');
    this.onReset();
  }

  private start(): Promise<Graph> {
    this.graph ??= this.build();
    return this.graph;
  }

  private async build(): Promise<Graph> {
    const ctx = new AudioContext({ latencyHint: 'balanced' });
    await ctx.audioWorklet.addModule(workletUrl);
    const input = ctx.createGain();
    const output = ctx.createGain();
    output.gain.value = this.level ** 2;
    const analyzer = new AudioWorkletNode(ctx, 'analyzer');
    analyzer.port.onmessage = (e: MessageEvent<FeatureFrame[]>) => this.onFrames(e.data);
    ctx.createMediaElementSource(this.media).connect(input);
    // Analysis taps the sound before the volume control, so turning it down does not calm the visuals.
    input.connect(analyzer).connect(ctx.destination); // the analyzer outputs silence; connecting it keeps it running
    input.connect(output).connect(ctx.destination);
    this.live = { ctx, input, output, analyzer };
    return this.live;
  }
}
