import type { MusicState } from './music/tracker';
import { PALETTES } from './render/palette';

export interface Change {
  scene: string;
  /** Seconds to blend over. */
  blend: number;
  /** Index into PALETTES. */
  palette: number;
}

const PHRASE_BEATS = 32;
const PHRASE_GAP = 20;
const DROP_GAP = 8;
const DRIFT_GAP = 45;

/** Decides when to move to another scene, so that changes land where the music changes. */
export class Director {
  auto = true;
  private current: string;
  private palette = 0;
  private since = 0;
  private lastPhrase = 0;
  private lastDrop = 0;
  private chosen: string | null = null;

  constructor(private readonly scenes: string[]) {
    this.current = scenes[0];
  }

  get scene(): string {
    return this.current;
  }

  choose(scene: string): void {
    this.chosen = scene === this.current ? null : scene;
  }

  /** `elapsed` is real time since the last call; `m.dt` is capped for the scenes and runs slow on slow machines. */
  update(m: MusicState, elapsed: number): Change | null {
    this.since += elapsed;
    const phrase = Math.floor(m.beatCount / PHRASE_BEATS);
    const newPhrase = m.locked && phrase !== this.lastPhrase && m.beatCount % PHRASE_BEATS < 2; // a stall may skip the first beat
    const dropped = m.drop > this.lastDrop + 0.5;
    this.lastPhrase = phrase;
    this.lastDrop = m.drop;

    if (this.chosen) return this.change(this.chosen, 1.2);
    if (!this.auto) return null;
    if (dropped && this.since >= DROP_GAP) return this.change(this.next(), 0.4);
    if (newPhrase && this.since >= PHRASE_GAP) return this.change(this.next(), 4);
    if (!m.locked && this.since >= DRIFT_GAP) return this.change(this.next(), 6);
    return null;
  }

  private next(): string {
    return this.scenes[(this.scenes.indexOf(this.current) + 1) % this.scenes.length];
  }

  private change(scene: string, blend: number): Change {
    this.current = scene;
    this.chosen = null;
    this.since = 0;
    this.palette = (this.palette + 1) % PALETTES.length;
    return { scene, blend, palette: this.palette };
  }
}
