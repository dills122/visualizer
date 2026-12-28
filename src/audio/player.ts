import { heardTime } from '../music/tracker';
import workletUrl from './analyzer.worklet.ts?worker&url';
import type { FeatureFrame } from './types';

interface Graph { ctx: AudioContext; analysed: GainNode; output: GainNode }
interface Source { node: MediaStreamAudioSourceNode; late: number; room: boolean }
type Report = FeatureFrame[] | { what: 'song' | 'quiet'; time: number };

/**
 * Plays a file and analyses it, or analyses sound that is already playing somewhere else.
 * Events: `state` (play, pause, position), `ended`, `error`, `deaf` when the music plays
 * but cannot be analysed, and `left` when the sound from elsewhere was taken away.
 */
export class Player extends EventTarget {
  onFrames: (frames: FeatureFrame[]) => void = () => {};
  /** The music jumped: forget what came before. */
  onReset: (to: 'song' | 'seek') => void = () => {};

  private readonly media = new Audio();
  private graph: Graph | null = null;
  private analysis: Promise<AudioWorkletNode> | null = null;
  private analyzer: AudioWorkletNode | null = null;
  private source: Source | null = null;
  /** Whether there is music in the sound from elsewhere, and when its song began. */
  private sounding = false;
  private songFrom = 0;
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
    const tell = (what: 'hold' | 'release') => { if (!this.source) this.analyzer?.port.postMessage(what); };
    for (const name of ['pause', 'waiting']) m.addEventListener(name, () => tell('hold'));
    for (const name of ['play', 'playing']) m.addEventListener(name, () => tell('release'));
    m.addEventListener('ended', () => this.dispatchEvent(new Event('ended')));
    m.addEventListener('error', () => {
      if (m.getAttribute('src')) this.dispatchEvent(new Event('error'));
    });
  }

  load(url: string): void {
    this.unfollow();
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

  get playing(): boolean { return this.source ? this.sounding : !this.media.paused && !this.failed; }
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
    if (!this.graph) return 0;
    const { ctx } = this.graph;
    // What a microphone hears has reached the listener as well. Our own way out to the speakers has no part in it.
    return this.source?.room ? ctx.currentTime + this.source.late : heardTime(ctx, this.source?.late);
  }

  /** How far into the song that is. */
  get songTime(): number {
    if (!this.graph) return 0;
    if (this.source) return this.heardTime - this.songFrom;
    return this.media.currentTime - (this.graph.ctx.currentTime - this.heardTime);
  }

  /**
   * Follow sound that is already playing somewhere else, such as in another tab, instead of a file. It is never
   * played from here, or it would be heard twice. `late` is how many seconds it takes to get here. `room` is for a
   * microphone, which hears the noise and the echo of a room as well.
   */
  follow(stream: MediaStream, late: number, { room = false } = {}): void {
    this.unfollow();
    this.media.pause();
    const { ctx, analysed } = this.start();
    const node = ctx.createMediaStreamSource(stream);
    const source = this.source = { node, late, room };
    node.connect(analysed);
    for (const track of stream.getAudioTracks()) {
      track.addEventListener('ended', () => {
        if (this.source !== source) return;
        this.unfollow();
        this.dispatchEvent(new Event('left'));
      });
    }
    void ctx.resume();
    this.listen();
    this.analyzer?.port.postMessage(room ? 'listen' : 'follow');
    this.onReset('song');
    this.dispatchEvent(new Event('state'));
  }

  /** Lets go of the sound from elsewhere, so the browser stops saying that it is being shared. */
  unfollow(): void {
    if (!this.source) return;
    this.source.node.disconnect();
    for (const track of this.source.node.mediaStream.getTracks()) track.stop();
    this.source = null;
    this.sounding = false;
    this.analyzer?.port.postMessage('unfollow');
    this.onReset('song');
    this.dispatchEvent(new Event('state'));
  }

  get following(): boolean { return this.source !== null; }

  private jumped(to: 'song' | 'seek'): void {
    this.analyzer?.port.postMessage('reset');
    this.onReset(to);
  }

  private start(): Graph {
    if (this.graph) return this.graph;
    const ctx = new AudioContext({ latencyHint: 'balanced' });
    const file = ctx.createMediaElementSource(this.media);
    const analysed = ctx.createGain();
    const output = ctx.createGain();
    output.gain.value = this.level ** 2;
    file.connect(output).connect(ctx.destination);
    // Analysis taps the sound before the volume control, so turning it down does not calm the visuals.
    file.connect(analysed);
    this.graph = { ctx, analysed, output };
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

  private async attach({ ctx, analysed }: Graph): Promise<AudioWorkletNode> {
    await ctx.audioWorklet.addModule(workletUrl);
    const analyzer = new AudioWorkletNode(ctx, 'analyzer', { channelCount: 2, channelCountMode: 'explicit' }); // whatever comes in, as two sides
    analyzer.port.onmessage = (e: MessageEvent<Report>) => this.hear(e.data);
    analysed.connect(analyzer).connect(ctx.destination); // the analyzer outputs silence; connecting it keeps it running
    if (this.source) analyzer.port.postMessage(this.source.room ? 'listen' : 'follow');
    else if (this.media.paused) analyzer.port.postMessage('hold');
    this.analyzer = analyzer;
    return analyzer;
  }

  private hear(report: Report): void {
    if (Array.isArray(report)) return this.onFrames(report);
    if (!this.source) return; // sent just before it was let go
    this.sounding = report.what === 'song';
    if (this.sounding) {
      this.songFrom = report.time;
      this.onReset('song');
    }
    this.dispatchEvent(new Event('state'));
  }
}
