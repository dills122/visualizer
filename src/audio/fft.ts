/** The Fourier transform of two Hann-windowed blocks at once: `re` and `im` hold it together, until it is taken apart. */
export class Transform {
  readonly re: Float32Array;
  readonly im: Float32Array;
  private readonly window: Float32Array;
  private readonly cos: Float32Array;
  private readonly sin: Float32Array;
  private readonly reversed: Uint32Array;

  constructor(readonly size: number) {
    const bits = Math.log2(size);
    if (!Number.isInteger(bits)) throw new Error('FFT size must be a power of two');
    this.re = new Float32Array(size);
    this.im = new Float32Array(size);
    this.window = new Float32Array(size);
    this.cos = new Float32Array(size / 2);
    this.sin = new Float32Array(size / 2);
    this.reversed = new Uint32Array(size);
    for (let i = 0; i < size; i++) {
      this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.reversed[i] = r;
    }
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / size);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / size);
    }
  }

  /** What a bin's |x|² is multiplied by so that a band's bins sum to its mean square. */
  get norm(): number {
    return 2 / (this.size * this.size * 0.375);
  }

  /** Reads `size` samples from each ring buffer, oldest first, starting at `offset`. */
  run(ring: Float32Array, second: Float32Array | null, offset: number): void {
    const { size, re, im } = this;
    for (let i = 0; i < size; i++) {
      const j = this.reversed[i];
      const at = (offset + i) % size;
      re[j] = ring[at] * this.window[i];
      im[j] = second ? second[at] * this.window[i] : 0;
    }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (2 * half);
      for (let start = 0; start < size; start += 2 * half) {
        for (let k = 0; k < half; k++) {
          const c = this.cos[k * step];
          const s = this.sin[k * step];
          const a = start + k;
          const b = a + half;
          const tr = re[b] * c - im[b] * s;
          const ti = re[b] * s + im[b] * c;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
  }
}

/** Power spectrum of a real, Hann-windowed block, scaled so a band's bins sum to its mean square. */
export class PowerSpectrum {
  readonly bins: Float32Array;
  private readonly transform: Transform;

  constructor(readonly size: number) {
    this.transform = new Transform(size);
    this.bins = new Float32Array(size / 2);
  }

  /** Reads `size` samples from the ring buffer, oldest first, starting at `offset`. */
  compute(ring: Float32Array, offset: number): Float32Array {
    const { bins, transform } = this;
    transform.run(ring, null, offset);
    const { re, im, norm } = transform;
    for (let k = 0; k < bins.length; k++) bins[k] = (re[k] * re[k] + im[k] * im[k]) * norm;
    return bins;
  }
}
