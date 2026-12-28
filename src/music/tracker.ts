import { SPECTRUM_BINS, TONES, TONE_PARTS, WAVE_POINTS, type FeatureFrame } from '../audio/types';
import { FlashLimiter } from './flash';

const MAX_STEP = 1 / 20;
/** Seconds by which a drop may be late and still be shown. */
const LATE_DROP = 1.5;
const PHRASE_BEATS = 32;
const NO_TONES = new Float32Array(TONES * TONE_PARTS);
/** Seconds a new tempo takes to become exact enough to count by. */
const SETTLE = 5;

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
  /** The same for a snare or a clap. */
  snare: number;
  /** What sings, a voice or the instrument with the tune: how strongly, 0..1. */
  lead: number;
  /** An envelope like `kick`, for each note or syllable of it. Dies away more slowly. */
  note: number;
  /** How high it is, 0..1 over three and a half octaves. Stays where it was while nothing sings. */
  pitch: number;
  /** Like `kick`, but predicted from the tempo, so it lands on time. */
  beatPulse: number;
  beatPhase: number;
  /** Beats since the first sound of the song. */
  beatCount: number;
  /** Goes up every 32 beats, counted from the first sound or the latest drop. */
  phrase: number;
  /** 0..31 */
  phraseBeat: number;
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
  /** The sound itself, -1..1. */
  waveform: Float32Array;
  /** The tones that stand out, and where, as `FeatureFrame` has them. These jump about: nothing here is smoothed. */
  tones: Float32Array;
}

export class MusicTracker {
  private readonly state: MusicState = emptyState();
  private readonly flashes = new FlashLimiter();
  /** Seconds of watching. What is heard jumps when headphones come or go, and flashes must be counted without. */
  private watched = 0;
  private queue: FeatureFrame[] = [];
  private current: FeatureFrame | null = null;
  private starved = 0;
  private presence = 0;
  private quietFor = Infinity;
  private lastHeard: number | null = null;
  /** Song time of the first sound. Producers start on beat one, even when the drums come later. */
  private firstSound: number | null = null;
  /** If the song was already sounding when we began to listen, it began at zero as far as we know. */
  private heardQuiet = false;
  /** Beats into the song, at a song time; null until a tempo has been found. */
  private position: { beats: number; song: number } | null = null;
  /**
   * After a jump the count is worked out from song time, starting here, until the tempo has settled.
   * From then on it is carried forward beat by beat.
   */
  private reference: { beats: number; song: number } | null = null;
  private lockedFor = 0;
  /** Beats per second over a long stretch: far more exact than the tempo of the moment. */
  private pace: number | null = null;
  private paceFrom: { beats: number; song: number } | null = null;
  private dropAt: number | null = null;
  private phraseStart = 0;
  private phrasesBefore = 0;

  /** `reducedMotion` is read again at every flash, so it may follow the system's setting. */
  constructor(private readonly opts: { readonly reducedMotion: boolean }) {}

  add(frames: FeatureFrame[]): void {
    this.queue.push(...frames);
  }

  /** Forget the sound, for a new song or a jump within one. Motion carries on from where it was. */
  reset(to: 'song' | 'seek' = 'song'): void {
    this.queue = [];
    this.current = null;
    this.lastHeard = null;
    this.lockedFor = 0;
    this.dropAt = null;
    this.reference = this.position;
    this.state.locked = false;
    this.state.drop = 0;
    if (to === 'song') {
      this.firstSound = null;
      this.heardQuiet = false;
      this.position = null;
      this.reference = null;
      this.pace = null;
      this.phraseStart = 0;
      this.phrasesBefore = this.state.phrase + 1;
    }
  }

  /**
   * Whether nothing has been drawn for a while: the page is out of sight, or its graphics have failed and the music
   * plays on. Then `keepUp` is needed, or hours of sound would pile up here. No headphones are this slow.
   */
  get behind(): boolean {
    return this.queue.length > 0 && this.queue[this.queue.length - 1].time - this.queue[0].time > 2;
  }

  /** For when nothing is being drawn: stay in time, so nothing is left over when drawing starts again. */
  keepUp(heard: number, song = heard): void {
    const { watched } = this;
    this.update(heard, this.lastHeard === null ? 0 : heard - this.lastHeard, song);
    this.watched = watched; // the next frame that is seen counts all the time since the last one
    this.state.drop = 0;
  }

  /**
   * `heard` is the stream time now reaching the listener's ears, `dt` is wall time since the last
   * call, and `song` is how far into the song that is. Pausing and seeking move `song` but not `heard`.
   */
  update(heard: number, dt: number, song = heard): MusicState {
    const s = this.state;
    const step = Math.min(MAX_STEP, Math.max(0, dt));
    s.time = heard;
    s.dt = step;
    this.watched += Math.max(0, dt);

    let kick = 0;
    let hat = 0;
    let snare = 0;
    let note = 0;
    let droppedAgo: number | null = null;
    let taken = 0;
    while (taken < this.queue.length && this.queue[taken].time <= heard) {
      const f = this.queue[taken++];
      this.current = f;
      if (this.firstSound === null && f.level > 0.1) this.firstSound = this.heardQuiet ? song - (heard - f.time) : 0;
      this.heardQuiet ||= f.level <= 0.1;
      const ago = heard - f.time;
      // Building a scene can hold the page up. A drop is worth showing late; a kick is not.
      if (f.drop && ago < LATE_DROP) droppedAgo = ago;
      if (ago > 0.12) continue;
      kick = Math.max(kick, f.kick);
      hat = Math.max(hat, f.hat);
      snare = Math.max(snare, f.snare);
      note = Math.max(note, f.note);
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
    s.lead = follow(s.lead, f?.lead ?? 0, 0.025, 0.2);
    if (f && f.lead > 0.12) s.pitch = follow(s.pitch, f.pitch, 0.05, 0.05);
    s.intensity = follow(s.intensity, f?.intensity ?? 0, 0.25, 0.6);
    for (let i = 0; i < SPECTRUM_BINS; i++) s.spectrum[i] = follow(s.spectrum[i], f?.spectrum[i] ?? 0, 0.012, 0.16);
    for (let i = 0; i < WAVE_POINTS; i++) s.waveform[i] = follow(s.waveform[i], f?.waveform[i] ?? 0, 0.012, 0.012);
    s.tones.set(f?.tones ?? NO_TONES);
    // Held for a moment, so one missing kick does not dim the beat.
    this.quietFor = (f?.level ?? 0) > 0.04 ? 0 : this.quietFor + step;
    this.presence = follow(this.presence, this.quietFor < 0.7 ? 1 : 0, 0.05, 0.3);

    s.kick = Math.max(s.kick * Math.exp(-step / 0.16), kick ** 0.6);
    s.hat = Math.max(s.hat * Math.exp(-step / 0.07), hat > 0 ? 0.4 + 0.6 * hat : 0);
    s.snare = Math.max(s.snare * Math.exp(-step / 0.12), snare ** 0.6);
    s.note = Math.max(s.note * Math.exp(-step / 0.28), note ** 0.6);
    const dropped = droppedAgo !== null;
    s.drop = dropped ? 1 : s.drop * Math.exp(-step / 1.8);

    this.followBeat(heard, song, droppedAgo, step);
    s.flow += step * (0.12 + (0.35 * s.level + 0.6 * s.bass + 0.45 * s.lead + 0.2 * s.note) * (0.3 + 1.1 * s.intensity) + 1.2 * s.drop);
    this.flash(kick, dropped, step);
    return s;
  }

  private followBeat(heard: number, song: number, droppedAgo: number | null, step: number): void {
    const s = this.state;
    const grid = this.starved < 0.15 ? this.current?.beat : undefined;
    const elapsed = this.lastHeard === null ? 0 : heard - this.lastHeard;
    this.lastHeard = heard;
    if (droppedAgo !== null) {
      // Scenes feel the new phrase at once; which beat it began on is settled when there is a tempo.
      this.dropAt = song - droppedAgo;
      s.phrase++;
      s.phraseBeat = 0;
      this.phrasesBefore = s.phrase;
    }
    s.locked = !!grid && grid.period > 0 && grid.confidence > (s.locked ? 0.3 : 0.4);
    if (!grid || !s.locked) {
      s.beatPulse = s.kick;
      s.beatPhase = 0;
      // Keep counting through a breakdown, though not through a pause, when the clock runs on without the music.
      if (grid && this.position && this.lockedFor >= SETTLE) {
        this.position = { beats: this.position.beats + (elapsed * s.bpm) / 60, song };
      }
      return;
    }
    const beatsPerSecond = 1 / grid.period;
    s.bpm = 60 * beatsPerSecond;
    const phase = (heard - grid.anchor) * beatsPerSecond;
    s.beatPhase = phase - Math.floor(phase);

    // The grid says where in the beat we are. This says which beat it is.
    const settled = this.lockedFor >= SETTLE && this.position !== null;
    let expected: number;
    if (settled) {
      expected = this.position!.beats + elapsed * beatsPerSecond;
    } else {
      const from = this.reference ?? { beats: 0, song: this.firstSound ?? song };
      const pace = this.pace !== null && Math.abs(this.pace / beatsPerSecond - 1) < 0.03 ? this.pace : beatsPerSecond;
      expected = from.beats + (song - from.song) * pace;
    }
    const beats = Math.round(expected - s.beatPhase) + s.beatPhase;
    this.position = { beats, song };
    s.beatCount = settled ? Math.max(s.beatCount, Math.floor(beats)) : Math.floor(beats);
    this.lockedFor += step;

    if (!settled) {
      this.paceFrom = this.position;
    } else if (this.paceFrom && song - this.paceFrom.song > 8) {
      this.pace = (beats - this.paceFrom.beats) / (song - this.paceFrom.song);
    }
    if (this.dropAt !== null) {
      this.phraseStart = Math.round(beats - (song - this.dropAt) * beatsPerSecond);
      this.dropAt = null;
    }
    const since = s.beatCount - this.phraseStart;
    s.phrase = this.phrasesBefore + Math.floor(since / PHRASE_BEATS);
    s.phraseBeat = since - Math.floor(since / PHRASE_BEATS) * PHRASE_BEATS;

    const fullness = 0.3 + 0.7 * Math.min(1, Math.max(0, (s.intensity - 0.15) / 0.4));
    s.beatPulse = Math.exp((-s.beatPhase * grid.period) / 0.13) * this.presence * fullness;
  }

  private flash(kick: number, dropped: boolean, step: number): void {
    const s = this.state;
    const wanted = dropped ? 1 : kick * 0.35 * s.intensity;
    const lit = this.flashes.trigger(wanted, this.watched) * (this.opts.reducedMotion ? 0.25 : 1);
    s.flash = Math.max(s.flash * Math.exp(-step / 0.14), lit);
  }
}

/**
 * The stream time now reaching the listener, allowing for wireless headphones and the like.
 * `late` is how long sound from elsewhere takes to get here, on its way past the speakers.
 */
export function heardTime(ctx: { currentTime: number; baseLatency: number; outputLatency?: number }, late = 0): number {
  return ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0) + late;
}

function emptyState(): MusicState {
  return {
    time: 0, dt: 0, level: 0, bass: 0, mid: 0, high: 0, kick: 0, hat: 0, snare: 0, lead: 0, note: 0, pitch: 0.4,
    beatPulse: 0, beatPhase: 0, beatCount: 0, phrase: 0, phraseBeat: 0, bpm: 0, locked: false,
    flow: 0, intensity: 0, drop: 0, flash: 0, spectrum: new Float32Array(SPECTRUM_BINS), waveform: new Float32Array(WAVE_POINTS),
    tones: new Float32Array(TONES * TONE_PARTS),
  };
}
