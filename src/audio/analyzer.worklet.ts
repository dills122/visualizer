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
    // While nothing is connected, or it has nothing to play, there may be no input at all.
    const silence = outputs[0][0];
    const [left = silence, right = left] = inputs[0];
    if (this.mono.length !== left.length) this.mono = new Float32Array(left.length);
    for (let i = 0; i < left.length; i++) this.mono[i] = (left[i] + right[i]) / 2;
    const frames = this.analyzer.process(this.mono, currentTime, left, right);
    if (frames.length > 0) this.port.postMessage(frames, frames.flatMap((f) => [f.spectrum.buffer, f.tones.buffer]));
    return true;
  }
}

registerProcessor('analyzer', AnalyzerProcessor);
