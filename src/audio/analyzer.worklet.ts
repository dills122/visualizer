import { LiveAnalyzer } from './live';

declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor { readonly port: MessagePort; }
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

/** Runs the analyzer on the audio thread, so a busy page cannot make it miss a beat. */
class AnalyzerProcessor extends AudioWorkletProcessor {
  private readonly analyzer = new LiveAnalyzer(sampleRate);
  private mono = new Float32Array(128);

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<'reset' | 'hold' | 'release' | 'follow' | 'listen' | 'unfollow'>) => this.analyzer[e.data]();
    this.analyzer.onChange = (what, time) => this.port.postMessage({ what, time });
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const channels = inputs[0];
    const length = channels[0]?.length ?? outputs[0][0].length;
    if (this.mono.length !== length) this.mono = new Float32Array(length);
    this.mono.fill(0);
    for (const channel of channels) {
      for (let i = 0; i < length; i++) this.mono[i] += channel[i] / channels.length;
    }
    const frames = this.analyzer.process(this.mono, currentTime);
    if (frames.length > 0) this.port.postMessage(frames, frames.map((f) => f.spectrum.buffer));
    return true;
  }
}

registerProcessor('analyzer', AnalyzerProcessor);
