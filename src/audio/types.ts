export const SPECTRUM_BINS = 64;
export const WAVE_POINTS = 256;
/** How many tones are told apart at a time, and the numbers each is given by. */
export const TONES = 48;
export const TONE_PARTS = 4;

/** Beats fall at `anchor + n * period`. */
export interface BeatGrid {
  /** Stream time of a recent beat, in seconds. */
  anchor: number;
  /** Seconds per beat; 0 when no tempo has been found. */
  period: number;
  /** 0..1 */
  confidence: number;
}

export interface FeatureFrame {
  /** Stream time of the newest sample in this frame, in seconds. */
  time: number;
  /** Loudness and band levels, 0..1, normalised against recent peaks. */
  level: number;
  bass: number;
  mid: number;
  high: number;
  /** Strength of an onset in this frame, or 0 when there is none. */
  kick: number;
  hat: number;
  /** The same for a snare or a clap. */
  snare: number;
  /** What sings, a voice or the instrument with the tune: how strongly, 0..1. */
  lead: number;
  /** Strength of a note or syllable of it that starts in this frame, or 0. */
  note: number;
  /** How high it is, 0..1 over three and a half octaves. Kept while nothing sings. */
  pitch: number;
  /** Log-spaced from 30 Hz to 16 kHz, 0..1. */
  spectrum: Float32Array;
  /** About a fiftieth of a second of the sound itself, -1..1, scaled so that the loudest recent moment fills it. */
  waveform: Float32Array;
  /**
   * The tones that stand out, the loudest first, four numbers each: how high (as in `spectrum`), how loud, where between
   * the speakers (-1 left, 1 right), and how wide (0 is a point, 1 fills the room). The loudness of a missing one is 0.
   */
  tones: Float32Array;
  beat: BeatGrid;
  /** 0 in a breakdown, 1 at full tilt. */
  intensity: number;
  drop: boolean;
}
