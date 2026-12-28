import { BandAnalyzer } from './bands';
import { PowerSpectrum } from './fft';
import { LeadFinder } from './lead';
import { Echo } from './room';
import { SectionTracker } from './sections';
import { TempoTracker } from './tempo';
import { ToneFinder } from './tones';
import type { FeatureFrame } from './types';
import { WaveformCutter } from './waveform';

const WINDOW = 2048;
const HOP = 512;
/** Sound stays within 1, or a little over. Anything beyond this is damage. */
const LOUDEST = 100;
/** One sample that is not a number would spoil every average made from there on. It fails this test as well. */
const sound = (sample: number): number => (Math.abs(sample) < LOUDEST ? sample : 0);

/** Turns a stream of sound into feature frames. Knows nothing about where the sound comes from. */
export class Analyzer {
  private readonly spectrum = new PowerSpectrum(WINDOW);
  private readonly ring = new Float32Array(WINDOW);
  private readonly left = new Float32Array(WINDOW);
  private readonly right = new Float32Array(WINDOW);
  private bands!: BandAnalyzer;
  private leads!: LeadFinder;
  private tones!: ToneFinder;
  private waveform!: WaveformCutter;
  private echo: Echo | null = null;
  private readonly tempo: TempoTracker;
  private readonly sections = new SectionTracker();
  private count = 0;
  private startTime = 0;

  /** `echoes` is for sound that comes through a room. */
  constructor(private readonly sampleRate: number, startTime = 0, private readonly echoes = false) {
    this.tempo = new TempoTracker(sampleRate / HOP);
    this.reset(startTime);
  }

  /** Forget everything heard so far, for a seek or a new track. */
  reset(startTime: number): void {
    for (const ring of [this.ring, this.left, this.right]) ring.fill(0);
    this.count = 0;
    this.startTime = startTime;
    this.bands = new BandAnalyzer(this.sampleRate / WINDOW, WINDOW / 2, this.sampleRate / HOP, WINDOW / HOP);
    this.leads = new LeadFinder(this.sampleRate / WINDOW, WINDOW / 2, this.sampleRate / HOP, WINDOW / HOP);
    this.tones = new ToneFinder(this.sampleRate, WINDOW, this.sampleRate / HOP);
    this.waveform = new WaveformCutter(this.sampleRate / HOP);
    if (this.echoes) this.echo = new Echo(WINDOW / 2, this.sampleRate / HOP, WINDOW / HOP);
    this.tempo.reset();
    this.sections.reset();
  }

  /** Carry on after a gap: `gap` seconds of clock went by without any music, and it is now `time`. */
  resume(time: number, gap: number): void {
    this.startTime += time - this.now;
    this.tempo.shift(gap);
    this.sections.shift(gap);
  }

  /** Stream time of the next sample to be pushed. */
  get now(): number {
    return this.startTime + this.count / this.sampleRate;
  }

  /** The two sides are only needed where they differ from the whole. */
  push(mono: Float32Array, left = mono, right = mono): FeatureFrame[] {
    const frames: FeatureFrame[] = [];
    for (let i = 0; i < mono.length; i++) {
      const at = this.count % WINDOW;
      this.ring[at] = sound(mono[i]);
      this.left[at] = sound(left[i]);
      this.right[at] = sound(right[i]);
      this.count++;
      if (this.count % HOP === 0) frames.push(this.frame());
    }
    return frames;
  }

  private frame(): FeatureFrame {
    const time = this.now;
    const power = this.spectrum.compute(this.ring, this.count % WINDOW);
    const fresh = this.echo?.remove(power);
    const b = this.bands.push(power, fresh);
    const tune = this.leads.push(power, b.levelRaw, fresh);
    const section = this.sections.push(b.bassRaw, b.levelRaw, time);
    const beat = this.tempo.push(b.onset, time, b.kick > 0);
    return {
      time,
      level: b.level, bass: b.bass, mid: b.mid, high: b.high,
      kick: beat.confidence > 0.35 ? b.kick : b.clearKick, hat: b.hat,
      ...tune,
      spectrum: b.spectrum,
      waveform: this.waveform.cut(this.ring, this.count % WINDOW),
      tones: this.tones.find(this.left, this.right, this.count % WINDOW),
      beat,
      intensity: section.intensity,
      drop: section.drop,
    };
  }
}
