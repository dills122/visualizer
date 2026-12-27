import { heardTime } from '../music/tracker';
import workletUrl from './analyzer.worklet.ts?worker&url';
import type { FeatureFrame } from './types';

interface Graph { ctx: AudioContext; input: GainNode; output: GainNode }

/**
 * Plays a file and analyses whatever reaches its input.
 * Events: `state` (play, pause, position), `ended`, `error`, and `deaf` when the music plays
 * but cannot be analysed.
 */
export class Player extends EventTarget {
  onFrames: (frames: FeatureFrame[]) => void = () => {};
  /** The music jumped: forget what came before. */
  onReset: (to: 'song' | 'seek') => void = () => {};

  private readonly media = new Audio();
  private graph: Graph | null = null;
  private analysis: Promise<AudioWorkletNode> | null = null;
  private analyzer: AudioWorkletNode | null = null;
  private connected = false;
  private level = 1;

  constructor() {
    super();
    const m = this.media;
    m.preload = 'auto';
    for (const name of ['play', 'pause', 'timeupdate', 'durationchange', 'seeked']) {
      m.addEventListener(name, () => this.dispatchEvent(new Event('state')));
    }
    m.addEventListener('seeked', () => this.jumped('seek'));
    // Analysis waits out a pause or a stall, so the beat is still there when the music returns.
    for (const name of ['pause', 'waiting']) m.addEventListener(name, () => this.analyzer?.port.postMessage('hold'));
    for (const name of ['play', 'playing']) m.addEventListener(name, () => this.analyzer?.port.postMessage('release'));
    m.addEventListener('ended', () => this.dispatchEvent(new Event('ended')));
    m.addEventListener('error', () => {
      if (m.getAttribute('src')) this.dispatchEvent(new Event('error'));
    });
  }

  load(url: string): void {
    this.media.src = url;
    this.jumped('song');
  }

  /**
   * Must first be called from a click or key press, or the browser will not allow sound. Everything
   * that needs that permission happens before the first wait, since Safari forgets the click after it.
   */
  async play(): Promise<void> {
    const { ctx } = this.start();
    const resumed = ctx.resume();
    const played = this.media.play();
    this.listen();
    await Promise.all([resumed, played]);
  }

  pause(): void {
    this.media.pause();
  }

  seek(seconds: number): void {
    if (!Number.isFinite(this.media.duration)) return;
    this.media.currentTime = Math.min(this.media.duration, Math.max(0, seconds));
  }

  get playing(): boolean { return !this.media.paused && !this.failed; }
  /** The file could not be loaded or decoded. */
  get failed(): boolean { return this.media.error !== null; }
  get position(): number { return this.media.currentTime; }
  get duration(): number { return Number.isFinite(this.media.duration) ? this.media.duration : 0; }

  get volume(): number { return this.level; }
  set volume(value: number) {
    this.level = Math.min(1, Math.max(0, value));
    if (this.graph) this.graph.output.gain.setTargetAtTime(this.level ** 2, this.graph.ctx.currentTime, 0.02);
    this.dispatchEvent(new Event('state'));
  }

  /** The time, on the same clock as the feature frames, now reaching the listener's ears. */
  get heardTime(): number {
    return this.graph ? heardTime(this.graph.ctx) : 0;
  }

  /** How far into the song that is. */
  get songTime(): number {
    if (!this.graph || this.connected) return this.heardTime;
    return this.media.currentTime - (this.graph.ctx.currentTime - this.heardTime);
  }

  /** Listen to another source, such as a shared browser tab, instead of a file. */
  connect(create: (ctx: AudioContext) => AudioNode): void {
    const { ctx, input } = this.start();
    this.connected = true;
    create(ctx).connect(input);
    void ctx.resume();
    this.listen();
    this.jumped('song');
    this.analyzer?.port.postMessage('release');
  }

  private jumped(to: 'song' | 'seek'): void {
    this.analyzer?.port.postMessage('reset');
    this.onReset(to);
  }

  private start(): Graph {
    if (this.graph) return this.graph;
    const ctx = new AudioContext({ latencyHint: 'balanced' });
    const input = ctx.createGain();
    const output = ctx.createGain();
    output.gain.value = this.level ** 2;
    ctx.createMediaElementSource(this.media).connect(input);
    input.connect(output).connect(ctx.destination);
    this.graph = { ctx, input, output };
    return this.graph;
  }

  /** Adds the analyzer. If that fails the music still plays, and the next press of play tries again. */
  private listen(): void {
    this.analysis ??= this.attach(this.start());
    this.analysis.catch(() => {
      this.analysis = null;
      this.dispatchEvent(new Event('deaf'));
    });
  }

  private async attach({ ctx, input }: Graph): Promise<AudioWorkletNode> {
    await ctx.audioWorklet.addModule(workletUrl);
    const analyzer = new AudioWorkletNode(ctx, 'analyzer');
    analyzer.port.onmessage = (e: MessageEvent<FeatureFrame[]>) => this.onFrames(e.data);
    // Analysis taps the sound before the volume control, so turning it down does not calm the visuals.
    input.connect(analyzer).connect(ctx.destination); // the analyzer outputs silence; connecting it keeps it running
    if (this.media.paused && !this.connected) analyzer.port.postMessage('hold');
    this.analyzer = analyzer;
    return analyzer;
  }
}
