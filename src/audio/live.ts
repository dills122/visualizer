import { Analyzer } from './analyzer';
import { Room } from './room';
import type { FeatureFrame } from './types';

/** Quieter than this is silence. Compressed music leaves a faint hiss where there should be nothing. */
const HISS = 0.001;
/** Silence for this long is the end of a song, when nobody says so. */
const SONG_ENDS = 0.7;
/** And for this long, the music has stopped. */
const MUSIC_STOPS = 3;

/** Runs an analyzer against a real clock, through skipped calls, pauses and stalls. */
export class LiveAnalyzer {
  private analyzer: Analyzer | null = null;
  private held = false;
  private waiting = false;
  /** Clock time at the end of the last block that was not silence. */
  private soundUntil = 0;
  private following = false;
  private room: Room | null = null;
  private playing = false;

  /** While following: a song began, or the music stopped. Called before the frames it concerns. */
  onChange: (what: 'song' | 'quiet', time: number) => void = () => {};

  constructor(private readonly sampleRate: number) {}

  /** The music jumped: forget it. */
  reset(): void {
    this.analyzer = null;
  }

  /** The music stopped, and will carry on from the same place. */
  hold(): void {
    this.held = true;
    this.waiting = false;
  }

  /** The music is about to carry on. Analysis starts again with the first sound. */
  release(): void {
    this.waiting = this.held;
  }

  /** Follow sound that plays elsewhere. Only its silences say when a song stops or another begins. */
  follow(): void {
    this.following = true;
    this.room = null;
    this.held = this.playing = false;
    this.soundUntil = -Infinity;
    this.reset();
  }

  /** The same through a microphone, where it is never silent. */
  listen(): void {
    this.follow();
    this.room = new Room(this.sampleRate);
  }

  /** Back to a file, which says when it plays. */
  unfollow(): void {
    this.following = false;
    this.room = null;
    this.reset();
    this.hold();
  }

  /** `time` is the clock time of the first sample. The two sides tell where each sound stands. */
  process(mono: Float32Array, time: number, left = mono, right = mono): FeatureFrame[] {
    if (this.room) return this.overhear(this.room, mono, time);
    const loud = this.following ? mono.some((v) => Math.abs(v) > HISS) : mono.some((v) => v !== 0);
    if (this.following && time - this.soundUntil > SONG_ENDS) {
      if (loud) {
        // Finding the beat afresh is quicker than doubting the old one, even if it is the same song again.
        this.reset();
        this.playing = true;
        this.onChange('song', time);
      } else {
        if (this.playing && time - this.soundUntil > MUSIC_STOPS) {
          this.playing = false;
          this.onChange('quiet', time);
        }
        return [];
      }
    }
    if (this.held) {
      if (!this.waiting || !loud) return [];
      this.held = false;
      this.analyzer?.resume(time, time - this.soundUntil);
    }
    if (loud) this.soundUntil = time + mono.length / this.sampleRate;
    return this.analyse(mono, time, left, right);
  }

  /** Analysis begins with the first stir, and a song is announced once it is sure to be one. */
  private overhear(room: Room, mono: Float32Array, time: number): FeatureFrame[] {
    const { since } = room;
    const sound = room.hear(mono, time);
    if (room.music !== this.playing) {
      this.playing = room.music;
      this.onChange(this.playing ? 'song' : 'quiet', room.since ?? time);
    }
    if (room.since === null) return [];
    if (since === null) this.reset();
    return this.analyse(sound, time);
  }

  private analyse(mono: Float32Array, time: number, left = mono, right = mono): FeatureFrame[] {
    // The browser may skip calls while nothing is playing. Counting samples would then run
    // behind the clock and every hit would show late, so start again whenever they disagree.
    if (!this.analyzer || Math.abs(this.analyzer.now - time) > 0.005) {
      this.analyzer = new Analyzer(this.sampleRate, time, this.room !== null);
    }
    return this.analyzer.push(mono, left, right);
  }
}
