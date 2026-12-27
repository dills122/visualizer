import { Analyzer } from './analyzer';

declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor { readonly port: MessagePort; }
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

/** Runs the analyzer on the audio thread, so a busy page cannot make it miss a beat. */
class AnalyzerProcessor extends AudioWorkletProcessor {
  private analyzer: Analyzer | null = null;
  private mono = new Float32Array(128);

  constructor() {
    super();
    this.port.onmessage = () => { this.analyzer = null; };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const channels = inputs[0];
    const length = channels[0]?.length ?? outputs[0][0].length;
    if (this.mono.length !== length) this.mono = new Float32Array(length);
    this.mono.fill(0);
    for (const channel of channels) {
      for (let i = 0; i < length; i++) this.mono[i] += channel[i] / channels.length;
    }
    // The browser may skip calls while nothing is playing. Counting samples would then run
    // behind the clock and every hit would show late, so start again whenever they disagree.
    if (!this.analyzer || Math.abs(this.analyzer.now - currentTime) > 0.005) {
      this.analyzer = new Analyzer(sampleRate, currentTime);
    }
    const frames = this.analyzer.push(this.mono);
    if (frames.length > 0) this.port.postMessage(frames, frames.map((f) => f.spectrum.buffer));
    return true;
  }
}

registerProcessor('analyzer', AnalyzerProcessor);
