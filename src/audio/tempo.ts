import type { BeatGrid } from './types';

const HISTORY_SECONDS = 8;
const FASTEST = 190;
const SLOWEST = 72;
/** At or above this, a beat may really be half as fast, with hi-hats in between. */
const DOUBTFUL = 132;
/** Kicks for each beat of a fast song. Slow ones, counted twice too fast, have fewer. */
const FEW_KICKS = 0.58;
const MANY_KICKS = 0.85;
const HARMONICS = [1, 0.8, 0.65, 0.5];
// An onset shows up in the analysis window a little after it happens.
const ONSET_DELAY = 0.012;

const smoothstep = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

interface Candidate { score: number; lag: number }
interface Fit { period: number; anchor: number; confidence: number }

/** Finds a steady beat in an onset curve and keeps a smooth, predictable grid locked to it. */
export class TempoTracker {
  private readonly length: number;
  private history: Float32Array;
  private count = 0;
  private grid: BeatGrid = { anchor: 0, period: 0, confidence: 0 };
  private challenger = { period: 0, votes: 0 };
  private kicks: number[] = [];
  private halved = false;

  constructor(private readonly hopRate: number) {
    this.length = Math.round(HISTORY_SECONDS * hopRate);
    this.history = new Float32Array(this.length);
  }

  reset(): void {
    this.history.fill(0);
    this.count = 0;
    this.grid = { anchor: 0, period: 0, confidence: 0 };
    this.challenger = { period: 0, votes: 0 };
    this.kicks = [];
    this.halved = false;
  }

  /** Move the grid along the clock. */
  shift(seconds: number): void {
    this.grid.anchor += seconds;
    this.kicks = this.kicks.map((t) => t + seconds);
  }

  push(onset: number, time: number, kick = false): BeatGrid {
    if (kick) {
      if (time - this.kicks[this.kicks.length - 1] > 3) this.kicks = []; // the drums had stopped
      this.kicks.push(time);
    }
    this.history[this.count % this.length] = onset;
    this.count++;
    const ready = this.count > this.hopRate * 2.5;
    if (ready && this.count % Math.round(this.hopRate / 2) === 0) this.follow(this.fit(time), time);
    if (this.grid.period > 0) {
      const { anchor, period } = this.grid;
      this.grid.anchor = anchor + Math.floor((time - anchor) / period) * period;
    }
    return { ...this.grid };
  }

  private follow(fit: Fit, time: number): void {
    const g = this.grid;
    const ease = (from: number, to: number, k: number) => from + (to - from) * k;
    if (g.period > 0) {
      const similar = Math.abs(fit.period / g.period - 1) < 0.03;
      const beats = (fit.anchor - g.anchor) / g.period;
      const offBeat = beats - Math.round(beats);
      if (similar && Math.abs(offBeat) < 0.2) {
        // Same beat: drift toward the new estimate instead of jumping to it.
        g.period = ease(g.period, fit.period, 0.2);
        g.anchor += offBeat * g.period * 0.2;
        g.confidence = ease(g.confidence, fit.confidence, 0.5);
        this.challenger.votes = 0;
        return;
      }
    }
    // A different beat has to be found a few times running before it replaces the old one.
    const agrees = Math.abs(fit.period / this.challenger.period - 1) < 0.03;
    this.challenger = { period: fit.period, votes: agrees && fit.confidence > 0.3 ? this.challenger.votes + 1 : 1 };
    if (this.challenger.votes >= 3 || (g.confidence < 0.2 && this.challenger.votes >= 2)) {
      this.grid = { period: fit.period, anchor: fit.anchor, confidence: fit.confidence };
      this.grid.anchor += Math.floor((time - fit.anchor) / fit.period) * fit.period;
      this.challenger.votes = 0;
    } else {
      g.confidence = ease(g.confidence, 0, 0.15);
    }
  }

  /** How much of the history to use: only back to where the drums came in, so a breakdown does not count against them. */
  private usable(): number {
    const all = Math.min(this.count, this.length);
    const chunk = Math.round(this.hopRate / 2);
    const chunks = Math.floor(all / chunk);
    const activity = Array.from({ length: chunks }, (_, c) => {
      let sum = 0;
      for (let i = 0; i < chunk; i++) sum += this.history[(this.count - 1 - c * chunk - i) % this.length] ** 2;
      return sum;
    });
    const recent = (activity[0] + activity[1] + activity[2]) / 3;
    const quiet = (c: number) => activity[c] < recent * 0.15 && (c + 1 >= chunks || activity[c + 1] < recent * 0.15);
    let since = 0;
    while (since < chunks && !quiet(since)) since++;
    return since < chunks && since * chunk >= 2.5 * this.hopRate ? since * chunk : all;
  }

  private fit(time: number): Fit {
    const n = this.usable();
    const x = new Float32Array(n);
    let mean = 0;
    for (let i = 0; i < n; i++) {
      x[i] = this.history[(this.count - n + i) % this.length];
      mean += x[i] / n;
    }
    let energy = 0;
    const centred = x.map((v) => v - mean);
    for (const v of centred) energy += v * v;
    // Sustained sound ripples slightly and regularly; that is not a beat.
    const attack = smoothstep(0.03, 0.12, Math.sqrt(energy / n));
    if (attack === 0) return { period: 0.5, anchor: time, confidence: 0 };

    const maxLag = Math.floor(n * 0.62); // two bars at 100 BPM or faster, once the history is full
    const auto = new Float32Array(maxLag + 1);
    for (let lag = 1; lag <= maxLag; lag++) {
      let sum = 0;
      for (let i = lag; i < n; i++) sum += centred[i] * centred[i - lag];
      auto[lag] = (sum / (n - lag)) * (n / energy);
    }
    const autoAt = (lag: number) => {
      const i = Math.floor(lag);
      if (i + 1 > maxLag) return 0;
      return auto[i] + (auto[i + 1] - auto[i]) * (lag - i);
    };
    const comb = (lag: number) => {
      let sum = 0;
      let weight = 0;
      HARMONICS.forEach((w, h) => {
        if (lag * (h + 1) + 1 > maxLag) return;
        sum += w * autoAt(lag * (h + 1));
        weight += w;
      });
      return weight > 0 ? sum / weight : 0;
    };

    let best: Candidate = { score: -Infinity, lag: 0 };
    const scores: number[] = [];
    const lags: number[] = [];
    for (let bpm = SLOWEST; bpm <= FASTEST; bpm += 0.25) {
      const lag = (60 / bpm) * this.hopRate;
      const prior = Math.exp(-0.5 * (Math.log2(bpm / 125) / 0.9) ** 2);
      // If half this lag repeats just as well, the true beat is twice as fast.
      const halved = bpm * 2 <= FASTEST ? Math.max(0, comb(lag / 2)) : 0;
      const score = (comb(lag) - 0.5 * halved) * prior;
      scores.push(score);
      lags.push(lag);
      if (score > best.score) best = { score, lag };
    }
    best = this.relative(best, autoAt, comb, maxLag, lags, scores);
    const i = lags.indexOf(best.lag);
    let lag = best.lag;
    if (i > 0 && i < lags.length - 1) {
      const [a, b, c] = [scores[i - 1], scores[i], scores[i + 1]];
      const curve = a - 2 * b + c;
      if (curve < 0) lag += ((a - c) / (2 * curve)) * ((lags[i + 1] - lags[i - 1]) / 2);
    }

    // A broken beat repeats by the half bar or bar more than by the beat, so accept either as evidence,
    // once there has been time for more than one repeat.
    const trust = Math.min(1, Math.max(0, (n / this.hopRate - 3) / 3));
    const repeats = (beats: number) => (lag * beats + 1 < maxLag ? 0.8 * trust * autoAt(lag * beats) : 0);
    const strength = Math.max(comb(lag), repeats(2), repeats(4));
    const confidence = attack * Math.min(1, Math.max(0, (strength - 0.12) / 0.35));
    if (this.countsDouble(lag / this.hopRate, time)) lag *= 2;
    const offset = this.phase(x, lag);
    return {
      period: lag / this.hopRate,
      anchor: time - offset / this.hopRate - ONSET_DELAY,
      confidence,
    };
  }

  /**
   * Riffs and broken beats often repeat more every beat and a half, or every three sixteenths, than
   * every beat. Whole bars give them away: one and two bars repeat best at the true tempo.
   */
  private relative(
    best: Candidate, autoAt: (lag: number) => number, comb: (lag: number) => number,
    maxLag: number, lags: number[], scores: number[],
  ): Candidate {
    const held = this.grid.confidence > 0.3 ? (this.grid.period * this.hopRate) / (this.halved ? 2 : 1) : 0;
    const near = (measure: (lag: number) => number, lag: number) => {
      const slack = 1 + lag * 0.005;
      let peak = -1;
      for (let l = lag - slack; l <= lag + slack; l += 0.5) peak = Math.max(peak, measure(l));
      return peak;
    };
    if (best.lag * 4.1 >= maxLag) return best; // not even one bar to judge by yet
    // Two bars are the better evidence, where the history is long enough to hold them.
    const beats = best.lag * 8.1 < maxLag ? 8 : 4;
    const fit = (lag: number) => {
      const bars = beats === 8 ? near(autoAt, lag * 4) + 2 * near(autoAt, lag * 8) : 2 * near(autoAt, lag * 4);
      return Math.max(0, 0.7 * near(comb, lag) + bars) * (Math.abs(lag / held - 1) < 0.03 ? 1.15 : 1);
    };
    const family = [2 / 3, 3 / 4, 4 / 3, 3 / 2].map((r) => best.lag * r)
      .filter((lag) => lag >= lags[lags.length - 1] && lag <= lags[0] && lag * (beats + 0.1) < maxLag);
    const winner = family.reduce((a, b) => (fit(b) > fit(a) * (a === best.lag ? 1.05 : 1) ? b : a), best.lag);
    if (winner === best.lag) return best;
    const middle = lags.reduce((at, lag, i) => (Math.abs(lag - winner) < Math.abs(lags[at] - winner) ? i : at), 0);
    let found = middle;
    for (let i = Math.max(0, middle - 12); i <= Math.min(lags.length - 1, middle + 12); i++) if (scores[i] > scores[found]) found = i;
    return { score: scores[found], lag: lags[found] };
  }

  /**
   * Busy hi-hats make slow songs repeat as well at twice their speed. Their kicks give them away. Without steady
   * drums to judge by, as in a breakdown, the last answer stands.
   */
  private countsDouble(period: number, time: number): boolean {
    this.kicks = this.kicks.filter((t) => t > time - HISTORY_SECONDS);
    if (60 / period < DOUBTFUL) return false;
    const last = this.kicks[this.kicks.length - 1] ?? -Infinity;
    const span = last - this.kicks[0];
    if (span >= 5 && last > time - 1.5) {
      const each = (this.kicks.length - 1) / (span / period);
      this.halved = each < (this.halved ? MANY_KICKS : FEW_KICKS);
    }
    return this.halved;
  }

  /** Hops from the newest sample back to the most recent beat. */
  private phase(x: Float32Array, lag: number): number {
    const steps = Math.ceil(lag) * 2;
    const score = new Float32Array(steps);
    for (let s = 0; s < steps; s++) {
      const start = (s / steps) * lag;
      let weight = 1;
      for (let back = start; back < x.length - 1; back += lag) {
        const at = x.length - 1 - back;
        const i = Math.floor(at);
        const next = Math.min(x.length - 1, i + 1);
        score[s] += weight * (x[i] + (x[next] - x[i]) * (at - i));
        weight *= 0.94;
      }
    }
    let best = 0;
    for (let s = 1; s < steps; s++) if (score[s] > score[best]) best = s;
    const a = score[(best + steps - 1) % steps];
    const b = score[best];
    const c = score[(best + 1) % steps];
    const curve = a - 2 * b + c;
    const shift = curve < 0 ? (a - c) / (2 * curve) : 0;
    return ((best + shift) / steps) * lag;
  }
}
