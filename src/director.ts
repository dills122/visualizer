import type { MusicState } from './music/tracker';
import { PALETTES } from './render/palette';

export interface Change {
  scene: string;
  /** Seconds to blend over. */
  blend: number;
  /** Index into PALETTES. */
  palette: number;
}

/** What the director needs to know about a scene. */
export interface Listing {
  name: string;
  /** Scenes of one group look alike, so they are kept apart. */
  group: string;
  /** Too gentle to answer a drop with. */
  calm?: boolean;
}

const PHRASE_GAP = 20;
const DROP_GAP = 8;
const DRIFT_GAP = 45;

/** Decides when to move to another scene, so that changes land where the music changes. */
export class Director {
  auto = true;
  private current: string;
  private queue: Listing[] = [];
  private palette = 0;
  private since = 0;
  private lastPhrase = 0;
  private lastDrop = 0;
  private chosen: string | null = null;

  constructor(private readonly scenes: readonly Listing[], private readonly random: () => number = Math.random) {
    this.current = scenes[0].name;
    this.queue = this.shuffled().filter((s) => s.name !== this.current);
    this.refill();
  }

  get scene(): string {
    return this.current;
  }

  /** What an ordinary change would bring, and what a drop would, if that is something else. */
  get upcoming(): string[] {
    return [...new Set([this.next(), this.next(true)])];
  }

  /** The scene `by` places along from this one, as they are listed. */
  beside(by: number): string {
    const n = this.scenes.length;
    const at = this.scenes.findIndex((s) => s.name === (this.chosen ?? this.current));
    return this.scenes[(((at + by) % n) + n) % n].name;
  }

  choose(scene: string): void {
    this.chosen = scene === this.current ? null : scene;
  }

  /** `elapsed` is real time since the last call; `m.dt` is capped for the scenes and runs slow on slow machines. */
  update(m: MusicState, elapsed: number): Change | null {
    this.since += elapsed;
    const newPhrase = m.locked && m.phrase !== this.lastPhrase && m.phraseBeat < 2; // a stall may skip the first beat
    const dropped = m.drop > this.lastDrop + 0.5;
    this.lastPhrase = m.phrase;
    this.lastDrop = m.drop;

    if (this.chosen) return this.change(this.chosen, 1.2);
    if (!this.auto) return null;
    if (dropped && this.since >= DROP_GAP) return this.change(this.next(true), 0.4);
    if (newPhrase && this.since >= PHRASE_GAP) return this.change(this.next(), 4);
    if (!m.locked && this.since >= DRIFT_GAP) return this.change(this.next(), 6);
    return null;
  }

  private next(atDrop = false): string {
    return this.queue.find((s) => s.name !== this.current && !(atDrop && s.calm))!.name;
  }

  /** Every scene once, in a new order. */
  private shuffled(): Listing[] {
    const left = [...this.scenes];
    const order: Listing[] = [];
    while (left.length > 0) {
      const before = order.at(-1)?.group ?? this.queue.at(-1)?.group;
      const apart = left.filter((s) => s.group !== before);
      const from = apart.length > 0 ? apart : left;
      const pick = from[Math.floor(this.random() * from.length)];
      order.push(pick);
      left.splice(left.indexOf(pick), 1);
    }
    return order;
  }

  /** There is always something to come, for a phrase and for a drop. */
  private refill(): void {
    while (!this.queue.some((s) => s.name !== this.current && !s.calm)) {
      const more = this.shuffled();
      const last = this.queue.at(-1)?.name ?? this.current;
      if (more[0].name === last) more.push(more.shift()!);
      this.queue.push(...more);
    }
  }

  private change(scene: string, blend: number): Change {
    this.current = scene;
    const shown = this.queue.findIndex((s) => s.name === scene);
    if (shown >= 0) this.queue.splice(shown, 1);
    this.refill();
    this.chosen = null;
    this.since = 0;
    this.palette = (this.palette + 1) % PALETTES.length;
    return { scene, blend, palette: this.palette };
  }
}
