import { SPECTRUM_BINS, type FeatureFrame } from '../audio/types';
import { FlashLimiter } from './flash';

const MAX_STEP = 1 / 20;

/** Everything a scene may react to, for one rendered frame. */
export interface MusicState {
  time: number;
  dt: number;
  level: number;
  bass: number;
  mid: number;
  high: number;
  /** Envelopes: 1 at the hit, then decaying. */
  kick: number;
  hat: number;
  /** Like `kick`, but predicted from the tempo, so it lands on time. */
  beatPulse: number;
  beatPhase: number;
  beatCount: number;
  bpm: number;
  locked: boolean;
  /** Accumulated motion. Runs faster when the music is bigger. */
  flow: number;
  intensity: number;
  /** 1 at a drop, decaying over about four seconds. */
  drop: number;
  /** The only signal allowed to change the brightness of the whole frame. */
  flash: number;
  spectrum: Float32Array;
}

export class MusicTracker {
  private readonly state: MusicState = emptyState();
  private readonly flashes = new FlashLimiter();
  private queue: FeatureFrame[] = [];
  private current: FeatureFrame | null = null;
  private starved = 0;
  private presence = 0;
  private quietFor = Infinity;
  private position = 0;
  private lastHeard: number | null = null;

  constructor(private readonly opts: { reducedMotion: boolean }) {}

  add(frames: FeatureFrame[]): void {
    this.queue.push(...frames);
  }

  /** For a seek or a new track. Motion carries on from where it was. */
  reset(): void {
    this.queue = [];
    this.current = null;
    this.lastHeard = null;
    this.state.locked = false;
    this.state.drop = 0;
    this.flashes.reset();
  }

  /** `heard` is the stream time now reaching the listener's ears; `dt` is wall time since the last call. */
  update(heard: number, dt: number): MusicState {
    const s = this.state;
    const step = Math.min(MAX_STEP, Math.max(0, dt));
    s.time = heard;
    s.dt = step;

    let kick = 0;
    let hat = 0;
    let dropped = false;
    let taken = 0;
    while (taken < this.queue.length && this.queue[taken].time <= heard) {
      const f = this.queue[taken++];
      this.current = f;
      if (heard - f.time > 0.12) continue; // too old to show as a hit
      kick = Math.max(kick, f.kick);
      hat = Math.max(hat, f.hat);
      dropped ||= f.drop;
    }
    this.queue.splice(0, taken);
    this.starved = taken > 0 ? 0 : this.starved + step;
    const f = this.starved < 0.15 ? this.current : null;

    const follow = (now: number, target: number, attack: number, release: number) =>
      now + (target - now) * (1 - Math.exp(-step / (target > now ? attack : release)));
    s.level = follow(s.level, f?.level ?? 0, 0.03, 0.3);
    s.bass = follow(s.bass, f?.bass ?? 0, 0.015, 0.2);
    s.mid = follow(s.mid, f?.mid ?? 0, 0.03, 0.25);
    s.high = follow(s.high, f?.high ?? 0, 0.015, 0.12);
    s.intensity = follow(s.intensity, f?.intensity ?? 0, 0.25, 0.6);
    for (let i = 0; i < SPECTRUM_BINS; i++) s.spectrum[i] = follow(s.spectrum[i], f?.spectrum[i] ?? 0, 0.012, 0.16);
    // Held for a moment, so one missing kick does not dim the beat.
    this.quietFor = (f?.level ?? 0) > 0.04 ? 0 : this.quietFor + step;
    this.presence = follow(this.presence, this.quietFor < 0.7 ? 1 : 0, 0.05, 0.3);

    s.kick = Math.max(s.kick * Math.exp(-step / 0.16), kick > 0 ? 0.5 + 0.5 * kick : 0);
    s.hat = Math.max(s.hat * Math.exp(-step / 0.07), hat > 0 ? 0.4 + 0.6 * hat : 0);
    s.drop = dropped ? 1 : s.drop * Math.exp(-step / 1.8);

    this.followBeat(heard);
    s.flow += step * (0.12 + (0.5 * s.level + 0.6 * s.bass) * (0.3 + 1.1 * s.intensity) + 1.2 * s.drop);
    this.flash(kick, dropped, heard, step);
    return s;
  }

  private followBeat(heard: number): void {
    const s = this.state;
    const grid = this.current?.beat;
    const elapsed = this.lastHeard === null ? 0 : heard - this.lastHeard;
    this.lastHeard = heard;
    s.locked = !!grid && grid.period > 0 && grid.confidence > (s.locked ? 0.3 : 0.4);
    if (!grid || !s.locked) {
      s.beatPulse = s.kick;
      s.beatPhase = 0;
      return;
    }
    s.bpm = 60 / grid.period;
    const beats = (heard - grid.anchor) / grid.period;
    s.beatPhase = beats - Math.floor(beats);
    // Follow the grid's phase, but only ever count forwards.
    const expected = this.position + elapsed / grid.period;
    this.position = Math.round(expected - s.beatPhase) + s.beatPhase;
    s.beatCount = Math.max(s.beatCount, Math.floor(this.position));

    const fullness = 0.3 + 0.7 * Math.min(1, Math.max(0, (s.intensity - 0.15) / 0.4));
    s.beatPulse = Math.exp((-s.beatPhase * grid.period) / 0.13) * this.presence * fullness;
  }

  private flash(kick: number, dropped: boolean, heard: number, step: number): void {
    const s = this.state;
    const wanted = dropped ? 1 : kick * 0.35 * s.intensity;
    const lit = this.flashes.trigger(wanted, heard) * (this.opts.reducedMotion ? 0.25 : 1);
    s.flash = Math.max(s.flash * Math.exp(-step / 0.14), lit);
  }
}

/** The stream time now reaching the listener, allowing for wireless headphones and the like. */
export function heardTime(ctx: { currentTime: number; baseLatency: number; outputLatency?: number }): number {
  return ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
}

function emptyState(): MusicState {
  return {
    time: 0, dt: 0, level: 0, bass: 0, mid: 0, high: 0, kick: 0, hat: 0,
    beatPulse: 0, beatPhase: 0, beatCount: 0, bpm: 0, locked: false,
    flow: 0, intensity: 0, drop: 0, flash: 0, spectrum: new Float32Array(SPECTRUM_BINS),
  };
}
