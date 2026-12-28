import { WAVE_POINTS } from './types';

const STEP = 4;
/** Louder than this fills the height; quieter is silence rather than a track to be scaled up. */
const FLOOR = 0.01;

/** Cuts a stretch of sound for drawing. Each cut lines up with the last, as an oscilloscope's trigger does, so it does not jump about. */
export class WaveformCutter {
  private readonly points = new Float32Array(WAVE_POINTS * 2);
  private last = new Float32Array(WAVE_POINTS);
  private peak = FLOOR;

  /** `perSecond` is how often this will be called. `ring` holds eight samples for every point, starting at `from`. */
  constructor(private readonly perSecond: number) {}

  cut(ring: Float32Array, from: number): Float32Array {
    const { points, last } = this;
    let loudest = 0;
    for (let i = 0; i < points.length; i++) {
      let sum = 0;
      for (let k = 0; k < STEP; k++) sum += ring[(from + i * STEP + k) % ring.length];
      points[i] = sum / STEP;
      loudest = Math.max(loudest, Math.abs(points[i]));
    }
    this.peak = Math.max(FLOOR, loudest, this.peak * Math.exp(-1 / (4 * this.perSecond)));

    let start = 0;
    let best = -Infinity;
    for (let i = 1; i < WAVE_POINTS; i++) {
      if (!(points[i - 1] < 0 && points[i] >= 0)) continue;
      let match = points[i] - points[i - 1]; // with nothing to match, the steepest wins
      for (let k = 0; k < WAVE_POINTS; k += 2) match += points[i + k] * last[k];
      if (match > best) {
        best = match;
        start = i;
      }
    }
    const wave = new Float32Array(WAVE_POINTS);
    for (let i = 0; i < WAVE_POINTS; i++) wave[i] = points[start + i] / this.peak;
    this.last = wave;
    return wave;
  }
}
