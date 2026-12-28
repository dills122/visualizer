import { FLOOR, HIGH_HZ, LOW_HZ, Peak, RELEASE_SECONDS, lift, normalise } from './bands';
import { Transform } from './fft';
import { TONES, TONE_PARTS } from './types';

/** Of all the tones within one of these steps, only the loudest counts. */
const STEPS_PER_OCTAVE = 12;
/** A tone also shows as fainter ones close by, which are not there. */
const NEAR = 5;
const GHOST = 0.06;
/** The faintest tone worth telling, next to the loudest lately. */
const FAINTEST = 0.02;

/** Finds the tones that stand out in a sound, and where between the speakers each of them stands. */
export class ToneFinder {
  private readonly transform: Transform;
  private readonly left: Float32Array;
  private readonly right: Float32Array;
  /** How much of a bin is the same on both sides. */
  private readonly shared: Float32Array;
  private readonly loud: Float32Array;
  private readonly peak: Peak;
  private readonly best: Int32Array;

  constructor(sampleRate: number, private readonly window: number, hopRate: number, private readonly binHz = sampleRate / window) {
    const bins = window / 2;
    this.transform = new Transform(window);
    this.left = new Float32Array(bins);
    this.right = new Float32Array(bins);
    this.shared = new Float32Array(bins);
    this.loud = new Float32Array(bins);
    this.peak = new Peak(Math.exp(-1 / (RELEASE_SECONDS * hopRate)));
    this.best = new Int32Array(Math.ceil(Math.log2(HIGH_HZ / LOW_HZ) * STEPS_PER_OCTAVE) + 1);
  }

  /** Reads two ring buffers, oldest first, starting at `offset`. */
  find(left: Float32Array, right: Float32Array, offset: number): Float32Array {
    this.listen(left, right, offset);
    const { loud, best, binHz } = this;
    best.fill(0);
    let loudest = 0;
    const to = Math.min(loud.length - NEAR - 1, Math.floor(HIGH_HZ / binHz));
    for (let k = Math.ceil(LOW_HZ / binHz); k < to; k++) {
      loudest = Math.max(loudest, loud[k]);
      if (loud[k] <= loud[k - 1] || loud[k] < loud[k + 1]) continue;
      let around = 0;
      for (let n = Math.max(1, k - NEAR); n <= k + NEAR; n++) around = Math.max(around, loud[n]);
      if (loud[k] < around * GHOST) continue;
      const step = Math.round(Math.log2(Math.max(1, (k * binHz) / LOW_HZ)) * STEPS_PER_OCTAVE);
      if (loud[k] > loud[best[step]]) best[step] = k;
    }
    const reference = this.peak.push(loudest);
    const found = Array.from(best).filter((k) => k > 0 && loud[k] > Math.max(FLOOR, reference * FAINTEST));
    found.sort((a, b) => loud[b] - loud[a]);
    const out = new Float32Array(TONES * TONE_PARTS);
    found.slice(0, TONES).forEach((k, i) => out.set(this.describe(k, reference), i * TONE_PARTS));
    return out;
  }

  private listen(first: Float32Array, second: Float32Array, offset: number): void {
    const { transform, left, right, shared, loud, window, binHz } = this;
    transform.run(first, second, offset);
    const { re, im, norm } = transform;
    loud[0] = 0;
    for (let k = 1; k < left.length; k++) {
      // Two real sounds go through as one complex one. Each has a symmetry of its own, by which they come apart again.
      const n = window - k;
      const [ar, ai] = [(re[k] + re[n]) / 2, (im[k] - im[n]) / 2];
      const [br, bi] = [(im[k] + im[n]) / 2, (re[n] - re[k]) / 2];
      left[k] = (ar * ar + ai * ai) * norm;
      right[k] = (br * br + bi * bi) * norm;
      shared[k] = (ar * br + ai * bi) * norm;
      loud[k] = Math.sqrt((left[k] + right[k]) / 2) * lift(k * binHz);
    }
  }

  private describe(k: number, reference: number): [pitch: number, level: number, place: number, width: number] {
    const { loud, left, right, shared, binHz } = this;
    // The true height lies between the bins, under the top of the curve through these three.
    const [a, b, c] = [loud[k - 1], loud[k], loud[k + 1]].map((v) => Math.log(Math.max(v, 1e-9)));
    const bend = a - 2 * b + c;
    const hz = (k + (bend < 0 ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * bend))) : 0)) * binHz;
    let [l, r, both] = [0, 0, 0];
    for (let n = Math.max(1, k - 1); n <= k + 1; n++) {
      l += left[n];
      r += right[n];
      both += shared[n];
    }
    const [al, ar] = [Math.sqrt(l), Math.sqrt(r)];
    // What is loud on one side only is a point there. What is loud on both, but not the same, is all around.
    const evenly = Math.min(al, ar) / Math.max(al, ar);
    return [
      Math.max(0, Math.min(1, Math.log(hz / LOW_HZ) / Math.log(HIGH_HZ / LOW_HZ))),
      normalise(loud[k], reference) ** 0.7,
      (ar - al) / (ar + al),
      Math.max(0, Math.min(1, 1 - both / Math.max(al * ar, 1e-12))) * evenly,
    ];
  }
}
